import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual, randomUUID, scryptSync, createHash } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

try { process.loadEnvFile() } catch (error) { if (error.code !== 'ENOENT') throw error }

const port = Number(process.env.API_PORT || 8787)
const dataFile = resolve(process.env.DATA_FILE || 'data/store.sqlite')
mkdirSync(dirname(dataFile), { recursive: true })
const db = new DatabaseSync(dataFile)
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY, created_at TEXT NOT NULL, status TEXT NOT NULL,
    currency TEXT NOT NULL, total_cents INTEGER NOT NULL,
    items_json TEXT NOT NULL, customer_encrypted TEXT NOT NULL,
    stripe_session_id TEXT UNIQUE
  );
  CREATE TABLE IF NOT EXISTS inquiries (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, created_at TEXT NOT NULL,
    status TEXT NOT NULL, details_encrypted TEXT NOT NULL, user_id TEXT
  );
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
    password_salt TEXT NOT NULL, password_hash TEXT NOT NULL, created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS customer_sessions (
    token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS bookings (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at TEXT NOT NULL,
    status TEXT NOT NULL, details_encrypted TEXT NOT NULL, admin_note_encrypted TEXT
  );
  CREATE TABLE IF NOT EXISTS webhook_events (id TEXT PRIMARY KEY, received_at TEXT NOT NULL);
`)
for (const [table, column, definition] of [['orders', 'user_id', 'TEXT'], ['inquiries', 'user_id', 'TEXT']]) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all().map((row) => row.name)
  if (!columns.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
}

const products = {
  shirt: { name: 'Damn Good Holidays Tee', price: 5000, wearable: true },
  sweater: { name: 'Krusty Krab Holiday Crewneck', price: 5000, wearable: true },
  'cathedral-mug': { name: 'Cathedral Window Mug', price: 2500, wearable: false },
  'late-show-mug': { name: 'The Late Show Mug', price: 2500, wearable: false },
}
const sizeOptions = new Set(['S', 'M', 'L', 'XL', 'XXL'])
const freeShippingThresholdCents = 20_000
const adminAttempts = new Map()
const customerAuthAttempts = new Map()

function json(response, status, value, extraHeaders = {}) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extraHeaders })
  response.end(JSON.stringify(value))
}

async function readJson(request) {
  const buffers = []
  let length = 0
  for await (const chunk of request) {
    length += chunk.length
    if (length > 32_768) throw Object.assign(new Error('Request is too large.'), { status: 413 })
    buffers.push(chunk)
  }
  try { return JSON.parse(Buffer.concat(buffers).toString('utf8')) }
  catch { throw Object.assign(new Error('Please check the submitted information.'), { status: 400 }) }
}

function requiredSecrets() {
  const adminPassword = process.env.ADMIN_PASSWORD || ''
  const sessionSecret = process.env.SESSION_SECRET || ''
  let encryptionKey = null
  try { encryptionKey = Buffer.from(process.env.DATA_ENCRYPTION_KEY || '', 'base64') } catch { }
  return { adminPassword, sessionSecret, encryptionKey, configured: adminPassword.length >= 16 && sessionSecret.length >= 32 && encryptionKey?.length === 32 }
}

function encrypt(value) {
  const { encryptionKey } = requiredSecrets()
  if (encryptionKey?.length !== 32) throw new Error('Data encryption is not configured.')
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', encryptionKey, iv)
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()])
  return [iv.toString('base64'), cipher.getAuthTag().toString('base64'), encrypted.toString('base64')].join('.')
}

function decrypt(value) {
  const { encryptionKey } = requiredSecrets()
  const [iv, tag, ciphertext] = value.split('.')
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey, Buffer.from(iv, 'base64'))
  decipher.setAuthTag(Buffer.from(tag, 'base64'))
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64')), decipher.final()]).toString('utf8'))
}

function cookieValue(request, name) {
  const raw = request.headers.cookie || ''
  return raw.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1) || ''
}

function normalizedEmail(value) { return String(value || '').trim().toLowerCase() }
function passwordHash(password, salt) { return scryptSync(password, salt, 64).toString('hex') }
function customerForRequest(request) {
  const token = decodeURIComponent(cookieValue(request, 'customer_session'))
  if (!token) return null
  const session = db.prepare('SELECT user_id, expires_at FROM customer_sessions WHERE token_hash = ?').get(createHash('sha256').update(token).digest('hex'))
  if (!session || session.expires_at < Date.now()) {
    if (session) db.prepare('DELETE FROM customer_sessions WHERE token_hash = ?').run(createHash('sha256').update(token).digest('hex'))
    return null
  }
  return db.prepare('SELECT id, name, email, created_at FROM users WHERE id = ?').get(session.user_id) || null
}
function customerCookie(token, maxAge) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : ''
  return `customer_session=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure}`
}
function requireCustomer(request, response) {
  const user = customerForRequest(request)
  if (user) return user
  json(response, 401, { error: 'Please sign in to continue.' })
  return null
}
function safeUser(user) { return { id: user.id, name: user.name, email: user.email, createdAt: user.created_at } }

function makeSession(expiry) {
  const secret = requiredSecrets().sessionSecret
  const signature = createHmac('sha256', secret).update(String(expiry)).digest('base64url')
  return `${expiry}.${signature}`
}

function isAdmin(request) {
  const { sessionSecret } = requiredSecrets()
  const [expiryText, signature] = decodeURIComponent(cookieValue(request, 'admin_session')).split('.')
  const expiry = Number(expiryText)
  if (!expiry || expiry < Date.now() || !signature || !sessionSecret) return false
  const expected = createHmac('sha256', sessionSecret).update(String(expiry)).digest()
  let actual
  try { actual = Buffer.from(signature, 'base64url') } catch { return false }
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

function requireAdmin(request, response) {
  if (isAdmin(request)) return true
  json(response, 401, { error: 'Please sign in to view the admin area.' })
  return false
}

function validText(value, max = 180) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max
}

async function createStripeCustomer(contact, address) {
  const body = new URLSearchParams()
  body.set('name', contact.name.trim())
  body.set('email', contact.email.trim())
  body.set('phone', contact.phone.trim())
  for (const [prefix, value] of [['address', address], ['shipping[address]', address]]) {
    body.set(`${prefix}[line1]`, value.line1.trim())
    if (value.line2?.trim()) body.set(`${prefix}[line2]`, value.line2.trim())
    body.set(`${prefix}[city]`, value.city.trim())
    body.set(`${prefix}[state]`, value.region.trim())
    body.set(`${prefix}[postal_code]`, value.postal.trim())
    body.set(`${prefix}[country]`, value.country)
  }
  body.set('shipping[name]', contact.name.trim())
  body.set('shipping[phone]', contact.phone.trim())
  const response = await fetch('https://api.stripe.com/v1/customers', { method: 'POST', headers: { authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, 'content-type': 'application/x-www-form-urlencoded' }, body })
  const data = await response.json()
  if (!response.ok || !data.id) throw Object.assign(new Error('We couldn’t prepare secure checkout. Please try again.'), { status: 502 })
  return data.id
}

async function createStripeSession(orderId, stripeCustomerId, country, lines, subtotalCents, origin) {
  const secret = process.env.STRIPE_SECRET_KEY
  if (!secret) throw Object.assign(new Error('Secure checkout is being connected. Please try again later.'), { status: 503 })
  let shippingRates = {}
  try { shippingRates = JSON.parse(process.env.STRIPE_SHIPPING_RATE_IDS || '{}') } catch { }
  const freeShipping = subtotalCents >= freeShippingThresholdCents
  if (!freeShipping && !shippingRates[country]) throw Object.assign(new Error('Shipping for this country is being set up. Please contact the shop for help.'), { status: 503 })
  if (process.env.STRIPE_AUTOMATIC_TAX_ENABLED !== 'true') throw Object.assign(new Error('Secure checkout is being connected. Please try again later.'), { status: 503 })
  const body = new URLSearchParams()
  body.set('mode', 'payment')
  body.set('success_url', `${origin}/order-success?session_id={CHECKOUT_SESSION_ID}`)
  body.set('cancel_url', `${origin}/checkout?cancelled=1`)
  body.set('customer', stripeCustomerId)
  body.set('customer_update[name]', 'auto')
  body.set('customer_update[address]', 'auto')
  body.set('customer_update[shipping]', 'auto')
  body.set('customer_update[phone]', 'auto')
  body.set('billing_address_collection', 'auto')
  body.set('shipping_address_collection[allowed_countries][]', country)
  if (freeShipping) {
    body.set('shipping_options[0][shipping_rate_data][type]', 'fixed_amount')
    body.set('shipping_options[0][shipping_rate_data][fixed_amount][amount]', '0')
    body.set('shipping_options[0][shipping_rate_data][fixed_amount][currency]', 'usd')
    body.set('shipping_options[0][shipping_rate_data][display_name]', 'Free shipping')
  } else {
    body.set('shipping_options[0][shipping_rate]', shippingRates[country])
  }
  body.set('automatic_tax[enabled]', 'true')
  body.set('client_reference_id', orderId)
  body.set('metadata[orderId]', orderId)
  body.set('payment_intent_data[metadata][orderId]', orderId)
  lines.forEach((line, index) => {
    body.set(`line_items[${index}][price_data][currency]`, 'usd')
    body.set(`line_items[${index}][price_data][unit_amount]`, String(line.price))
    body.set(`line_items[${index}][price_data][product_data][name]`, line.size ? `${line.name} — size ${line.size}` : line.name)
    body.set(`line_items[${index}][quantity]`, String(line.qty))
  })
  const response = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/x-www-form-urlencoded' },
    body,
  })
  const data = await response.json()
  if (!response.ok || !data.url || !data.id) throw Object.assign(new Error('We couldn’t open secure checkout. Please try again.'), { status: 502 })
  return data
}

async function notifyInbox(kind, details, reference) {
  const key = process.env.RESEND_API_KEY
  const to = process.env.NOTIFICATION_EMAIL
  const from = process.env.NOTIFICATION_FROM
  if (!key || !to || !from) return false
  const subject = kind === 'meet-and-greet' ? 'New Colbert Christmas meet-and-greet request' : 'New Colbert Nation fan club inquiry'
  const text = [
    `Reference: ${reference}`,
    `Request type: ${kind}`,
    `Name: ${details.name}`,
    `Email: ${details.email}`,
    details.phone ? `Phone: ${details.phone}` : '',
    ...Object.entries(details).filter(([name]) => !['name', 'email', 'phone'].includes(name)).map(([name, value]) => `${name}: ${value}`),
  ].filter(Boolean).join('\n')
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, text }),
    })
    return response.ok
  } catch { return false }
}

function stripeSignatureValid(rawBody, header, secret) {
  const parts = Object.fromEntries((header || '').split(',').map((part) => part.split('=')))
  const timestamp = Number(parts.t)
  if (!timestamp || Math.abs(Date.now() / 1000 - timestamp) > 300 || !parts.v1) return false
  const expected = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest()
  const candidates = (header || '').split(',').filter((part) => part.startsWith('v1=')).map((part) => Buffer.from(part.slice(3), 'hex'))
  return candidates.some((candidate) => candidate.length === expected.length && timingSafeEqual(candidate, expected))
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`)
  try {
    if (request.method === 'GET' && url.pathname === '/api/health') return json(response, 200, { ok: true })

    if (request.method === 'GET' && url.pathname === '/api/auth/session') {
      const user = customerForRequest(request)
      return json(response, 200, { user: user ? safeUser(user) : null })
    }
    if (request.method === 'POST' && url.pathname === '/api/auth/signup') {
      const ip = request.socket.remoteAddress || 'unknown'
      const input = await readJson(request)
      const name = String(input.name || '').trim()
      const email = normalizedEmail(input.email)
      const password = String(input.password || '')
      const attemptKey = `${ip}:${email}`
      const attempt = customerAuthAttempts.get(attemptKey) || { count: 0, reset: Date.now() + 15 * 60_000 }
      if (attempt.reset < Date.now()) { attempt.count = 0; attempt.reset = Date.now() + 15 * 60_000 }
      if (attempt.count >= 12) return json(response, 429, { error: 'Too many account attempts. Please wait and try again.' })
      if (!validText(name, 120) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12 || password.length > 200) return json(response, 400, { error: 'Enter your name, a valid email, and a password with at least 12 characters.' })
      if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) { attempt.count += 1; customerAuthAttempts.set(attemptKey, attempt); return json(response, 409, { error: 'An account with this email already exists. Sign in instead.' }) }
      const id = randomUUID(), salt = randomBytes(16).toString('hex')
      db.prepare('INSERT INTO users (id, name, email, password_salt, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, name, email, salt, passwordHash(password, salt), new Date().toISOString())
      const token = randomBytes(32).toString('base64url'), maxAge = 30 * 24 * 60 * 60
      db.prepare('INSERT INTO customer_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(createHash('sha256').update(token).digest('hex'), id, Date.now() + maxAge * 1000)
      customerAuthAttempts.delete(attemptKey)
      return json(response, 201, { user: { id, name, email } }, { 'set-cookie': customerCookie(token, maxAge) })
    }
    if (request.method === 'POST' && url.pathname === '/api/auth/login') {
      const ip = request.socket.remoteAddress || 'unknown'
      const input = await readJson(request), email = normalizedEmail(input.email), password = String(input.password || '')
      const attemptKey = `${ip}:${email}`
      const attempt = customerAuthAttempts.get(attemptKey) || { count: 0, reset: Date.now() + 15 * 60_000 }
      if (attempt.reset < Date.now()) { attempt.count = 0; attempt.reset = Date.now() + 15 * 60_000 }
      if (attempt.count >= 12) return json(response, 429, { error: 'Too many account attempts. Please wait and try again.' })
      const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email)
      const supplied = user ? Buffer.from(passwordHash(password, user.password_salt), 'hex') : Buffer.alloc(64)
      const expected = user ? Buffer.from(user.password_hash, 'hex') : Buffer.alloc(64)
      if (!user || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) { attempt.count += 1; customerAuthAttempts.set(attemptKey, attempt); return json(response, 401, { error: 'Email or password did not match.' }) }
      const token = randomBytes(32).toString('base64url'), maxAge = 30 * 24 * 60 * 60
      db.prepare('INSERT INTO customer_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(createHash('sha256').update(token).digest('hex'), user.id, Date.now() + maxAge * 1000)
      customerAuthAttempts.delete(attemptKey)
      return json(response, 200, { user: safeUser(user) }, { 'set-cookie': customerCookie(token, maxAge) })
    }
    if (request.method === 'POST' && url.pathname === '/api/auth/logout') {
      const token = decodeURIComponent(cookieValue(request, 'customer_session'))
      if (token) db.prepare('DELETE FROM customer_sessions WHERE token_hash = ?').run(createHash('sha256').update(token).digest('hex'))
      return json(response, 200, { ok: true }, { 'set-cookie': customerCookie('', 0) })
    }
    if (request.method === 'GET' && url.pathname === '/api/account/overview') {
      const user = requireCustomer(request, response); if (!user) return
      const orders = db.prepare('SELECT id, created_at, status, currency, total_cents, items_json FROM orders WHERE user_id = ? ORDER BY created_at DESC').all(user.id)
      const bookings = db.prepare('SELECT id, created_at, status, details_encrypted, admin_note_encrypted FROM bookings WHERE user_id = ? ORDER BY created_at DESC').all(user.id)
      const membership = db.prepare("SELECT id, created_at, status FROM inquiries WHERE user_id = ? AND kind = 'fan-club' ORDER BY created_at DESC LIMIT 1").get(user.id)
      return json(response, 200, {
        user: safeUser(user),
        orders: orders.map((row) => ({ id: row.id, createdAt: row.created_at, status: row.status, currency: row.currency, totalCents: row.total_cents, items: JSON.parse(row.items_json) })),
        bookings: bookings.map((row) => ({ id: row.id, createdAt: row.created_at, status: row.status, details: decrypt(row.details_encrypted), adminNote: row.admin_note_encrypted ? decrypt(row.admin_note_encrypted) : '' })),
        fanCard: membership ? { status: membership.status, requestedAt: membership.created_at } : null,
      })
    }
    if (request.method === 'POST' && url.pathname === '/api/bookings') {
      const user = requireCustomer(request, response); if (!user) return
      const details = await readJson(request)
      const types = new Set(['in-person', 'zoom-interview', 'holiday-experience'])
      const travel = new Set(['standard-flight', 'private-jet', 'not-applicable'])
      const guests = Number(details.guests), days = Number(details.days)
      const validDate = /^\d{4}-\d{2}-\d{2}$/.test(details.date || '') && !Number.isNaN(Date.parse(`${details.date}T00:00:00Z`)) && details.date >= new Date().toISOString().slice(0, 10)
      const validTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(details.time || '')
      if (!types.has(details.experience) || !travel.has(details.travel) || !validText(details.location, 180) || !validDate || !validTime || !Number.isInteger(guests) || guests < 1 || guests > 20 || !Number.isInteger(days) || days < 1 || days > 30) return json(response, 400, { error: 'Complete the experience, a future date, time, location, guest count, and duration.' })
      if (requiredSecrets().encryptionKey?.length !== 32) return json(response, 503, { error: 'Secure booking requests are being prepared. Please try again later.' })
      const id = randomUUID()
      const payload = { ...details, name: user.name, email: user.email }
      db.prepare('INSERT INTO bookings (id, user_id, created_at, status, details_encrypted) VALUES (?, ?, ?, ?, ?)').run(id, user.id, new Date().toISOString(), 'request_received', encrypt(payload))
      const emailSent = await notifyInbox('meet-and-greet', payload, id)
      return json(response, 201, { received: true, reference: id, emailSent })
    }

    if (request.method === 'POST' && url.pathname === '/api/checkout/session') {
      const user = requireCustomer(request, response); if (!user) return
      const input = await readJson(request)
      if (!validText(input.name, 120) || !validText(input.email, 254) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email) || !validText(input.phone, 40)) return json(response, 400, { error: 'Enter your name, a valid email, and a phone number.' })
      const address = input.address || {}
      if (!validText(address.line1) || !validText(address.city) || !validText(address.region) || !validText(address.postal, 24) || !/^[A-Z]{2}$/.test(address.country || '')) return json(response, 400, { error: 'Complete all required shipping address fields.' })
      if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 20) return json(response, 400, { error: 'Your bag is empty or has too many line items.' })
      const lines = []
      for (const item of input.items) {
        const product = products[item.id]
        const qty = Number(item.qty)
        if (!product || !Number.isInteger(qty) || qty < 1 || qty > 10 || (product.wearable && !sizeOptions.has(item.size))) return json(response, 400, { error: 'A product, size, or quantity in your bag is no longer valid.' })
        lines.push({ id: item.id, name: product.name, size: product.wearable ? item.size : '', price: product.price, qty })
      }
      const subtotalCents = lines.reduce((sum, item) => sum + item.price * item.qty, 0)
      const orderId = randomUUID()
      if (requiredSecrets().encryptionKey?.length !== 32) return json(response, 503, { error: 'Secure checkout is being connected. Please try again later.' })
      let shippingRates = {}
      try { shippingRates = JSON.parse(process.env.STRIPE_SHIPPING_RATE_IDS || '{}') } catch { }
      const freeShipping = subtotalCents >= freeShippingThresholdCents
      if (!process.env.STRIPE_SECRET_KEY || (!freeShipping && !shippingRates[address.country]) || process.env.STRIPE_AUTOMATIC_TAX_ENABLED !== 'true') return json(response, 503, { error: !freeShipping && !shippingRates[address.country] ? 'Shipping for this country is being set up. Please contact the shop for help.' : 'Secure checkout is being connected. Please try again later.' })
      const origin = process.env.PUBLIC_BASE_URL || `${url.protocol}//${request.headers.host}`
      const stripeCustomerId = await createStripeCustomer({ ...input, name: user.name, email: user.email }, { ...address, country: address.country })
      const stripe = await createStripeSession(orderId, stripeCustomerId, address.country, lines, subtotalCents, origin)
      db.prepare('INSERT INTO orders (id, created_at, status, currency, total_cents, items_json, customer_encrypted, stripe_session_id, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(orderId, new Date().toISOString(), 'awaiting_payment', 'USD', subtotalCents, JSON.stringify(lines), encrypt({ name: user.name, email: user.email, phone: input.phone.trim(), address: { line1: address.line1.trim(), line2: (address.line2 || '').trim(), city: address.city.trim(), region: address.region.trim(), postal: address.postal.trim(), country: address.country } }), stripe.id, user.id)
      return json(response, 200, { checkoutUrl: stripe.url })
    }

    if (request.method === 'GET' && url.pathname === '/api/checkout/verify') {
      const sessionId = url.searchParams.get('session_id') || ''
      if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId) || !process.env.STRIPE_SECRET_KEY) return json(response, 400, { status: 'pending' })
      const result = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, { headers: { authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}` } })
      const session = await result.json()
      if (!result.ok) return json(response, 502, { status: 'pending' })
      if (session.payment_status === 'paid') {
        db.prepare("UPDATE orders SET status = 'paid', total_cents = COALESCE(?, total_cents), currency = COALESCE(?, currency) WHERE id = ? AND stripe_session_id = ?")
          .run(Number.isInteger(session.amount_total) ? session.amount_total : null, session.currency?.toUpperCase() || null, session.metadata?.orderId || session.client_reference_id, sessionId)
        return json(response, 200, { status: 'paid' })
      }
      return json(response, 200, { status: 'pending' })
    }

    if (request.method === 'POST' && url.pathname === '/api/inquiries') {
      const input = await readJson(request)
      const kind = input.kind
      const details = input.details || {}
      if (!['meet-and-greet', 'fan-club'].includes(kind) || !validText(details.name, 120) || !validText(details.email, 254) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email)) return json(response, 400, { error: 'Enter your name and a valid email address.' })
      const user = kind === 'fan-club' ? requireCustomer(request, response) : null
      if (kind === 'fan-club' && !user) return
      if (!requiredSecrets().encryptionKey || requiredSecrets().encryptionKey.length !== 32) return json(response, 503, { error: 'Request intake is being prepared. Please try again later.' })
      const id = randomUUID()
      db.prepare('INSERT INTO inquiries (id, kind, created_at, status, details_encrypted, user_id) VALUES (?, ?, ?, ?, ?, ?)').run(id, kind, new Date().toISOString(), 'new', encrypt(details), user?.id || null)
      const emailSent = await notifyInbox(kind, details, id)
      return json(response, 201, { received: true, reference: id, emailSent })
    }

    if (request.method === 'POST' && url.pathname === '/api/webhooks/stripe') {
      const chunks = []
      let rawLength = 0
      for await (const chunk of request) {
        rawLength += chunk.length
        if (rawLength > 1_048_576) return json(response, 413, { error: 'Webhook payload is too large.' })
        chunks.push(chunk)
      }
      const raw = Buffer.concat(chunks)
      const hookSecret = process.env.STRIPE_WEBHOOK_SECRET
      if (!hookSecret || !stripeSignatureValid(raw.toString('utf8'), request.headers['stripe-signature'], hookSecret)) return json(response, 400, { error: 'Invalid webhook signature.' })
      const event = JSON.parse(raw.toString('utf8'))
      if (event.type === 'checkout.session.completed' && event.data.object.payment_status === 'paid') {
        const session = event.data.object
        db.prepare("UPDATE orders SET status = 'paid', total_cents = COALESCE(?, total_cents), currency = COALESCE(?, currency) WHERE id = ? AND stripe_session_id = ?")
          .run(Number.isInteger(session.amount_total) ? session.amount_total : null, session.currency?.toUpperCase() || null, session.metadata?.orderId || session.client_reference_id, session.id)
      } else if (event.type === 'checkout.session.expired') {
        const session = event.data.object
        db.prepare("UPDATE orders SET status = 'expired' WHERE id = ? AND stripe_session_id = ? AND status = 'awaiting_payment'").run(session.metadata?.orderId || session.client_reference_id, session.id)
      }
      db.prepare('INSERT OR IGNORE INTO webhook_events (id, received_at) VALUES (?, ?)').run(event.id, new Date().toISOString())
      return json(response, 200, { received: true })
    }

    if (request.method === 'POST' && url.pathname === '/api/admin/login') {
      const config = requiredSecrets()
      if (!config.configured) return json(response, 503, { error: 'Admin access is not configured on this server yet.' })
      const ip = request.socket.remoteAddress || 'unknown'
      const attempt = adminAttempts.get(ip) || { count: 0, reset: Date.now() + 15 * 60_000 }
      if (attempt.reset < Date.now()) { attempt.count = 0; attempt.reset = Date.now() + 15 * 60_000 }
      if (attempt.count >= 8) return json(response, 429, { error: 'Too many sign-in attempts. Please wait and try again.' })
      const input = await readJson(request)
      const supplied = Buffer.from(String(input.password || ''))
      const expected = Buffer.from(config.adminPassword)
      const matches = supplied.length === expected.length && timingSafeEqual(supplied, expected)
      if (!matches) { attempt.count += 1; adminAttempts.set(ip, attempt); return json(response, 401, { error: 'That password didn’t match.' }) }
      adminAttempts.delete(ip)
      const expiry = Date.now() + 8 * 60 * 60_000
      const secure = process.env.NODE_ENV === 'production' ? '; Secure' : ''
      return json(response, 200, { ok: true }, { 'set-cookie': `admin_session=${encodeURIComponent(makeSession(expiry))}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${secure}` })
    }

    if (request.method === 'GET' && url.pathname === '/api/admin/session') {
      if (!requiredSecrets().configured) return json(response, 200, { configured: false, authenticated: false })
      return json(response, 200, { configured: true, authenticated: isAdmin(request) })
    }

    if (request.method === 'POST' && url.pathname === '/api/admin/logout') {
      return json(response, 200, { ok: true }, { 'set-cookie': 'admin_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' })
    }

    if (url.pathname.startsWith('/api/admin/')) {
      if (!requireAdmin(request, response)) return
      if (request.method === 'GET' && url.pathname === '/api/admin/overview') {
        const orders = db.prepare('SELECT COUNT(*) AS count, COALESCE(SUM(CASE WHEN status = \'paid\' THEN total_cents ELSE 0 END), 0) AS paid_cents FROM orders').get()
        const inquiries = db.prepare('SELECT kind, COUNT(*) AS count FROM inquiries GROUP BY kind').all()
        const byKind = Object.fromEntries(inquiries.map((row) => [row.kind, row.count]))
        return json(response, 200, { orders: orders.count, paidCents: orders.paid_cents, meetRequests: (byKind['meet-and-greet'] || 0) + db.prepare('SELECT COUNT(*) AS count FROM bookings').get().count, fanClubRequests: byKind['fan-club'] || 0, customers: db.prepare('SELECT COUNT(*) AS count FROM users').get().count })
      }
      if (request.method === 'GET' && url.pathname === '/api/admin/orders') {
        const rows = db.prepare('SELECT * FROM orders ORDER BY created_at DESC').all()
        return json(response, 200, { orders: rows.map((row) => ({ id: row.id, createdAt: row.created_at, status: row.status, currency: row.currency, totalCents: row.total_cents, items: JSON.parse(row.items_json), customer: decrypt(row.customer_encrypted) })) })
      }
      if (request.method === 'GET' && url.pathname === '/api/admin/inquiries') {
        const rows = db.prepare('SELECT * FROM inquiries ORDER BY created_at DESC').all()
        return json(response, 200, { inquiries: rows.map((row) => ({ id: row.id, kind: row.kind, createdAt: row.created_at, status: row.status, details: decrypt(row.details_encrypted) })) })
      }
      if (request.method === 'GET' && url.pathname === '/api/admin/bookings') {
        const rows = db.prepare('SELECT b.*, u.name, u.email FROM bookings b JOIN users u ON u.id = b.user_id ORDER BY b.created_at DESC').all()
        return json(response, 200, { bookings: rows.map((row) => ({ id: row.id, createdAt: row.created_at, status: row.status, details: decrypt(row.details_encrypted), adminNote: row.admin_note_encrypted ? decrypt(row.admin_note_encrypted) : '', customer: { name: row.name, email: row.email } })) })
      }
      if (request.method === 'GET' && url.pathname === '/api/admin/customers') {
        const users = db.prepare('SELECT id, name, email, created_at FROM users ORDER BY created_at DESC').all()
        return json(response, 200, { customers: users.map((user) => ({ ...safeUser(user), orderCount: db.prepare('SELECT COUNT(*) AS count FROM orders WHERE user_id = ?').get(user.id).count, bookingCount: db.prepare('SELECT COUNT(*) AS count FROM bookings WHERE user_id = ?').get(user.id).count, fanCardStatus: db.prepare("SELECT status FROM inquiries WHERE user_id = ? AND kind = 'fan-club' ORDER BY created_at DESC LIMIT 1").get(user.id)?.status || 'not joined' })) })
      }
      if (request.method === 'PATCH' && /^\/api\/admin\/orders\/[\w-]+$/.test(url.pathname)) {
        const id = url.pathname.split('/').at(-1), input = await readJson(request)
        if (!['paid', 'fulfilled', 'cancelled', 'refunded'].includes(input.status)) return json(response, 400, { error: 'Choose a valid order status.' })
        const result = db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(input.status, id)
        return json(response, result.changes ? 200 : 404, { updated: Boolean(result.changes) })
      }
      if (request.method === 'PATCH' && /^\/api\/admin\/bookings\/[\w-]+$/.test(url.pathname)) {
        const id = url.pathname.split('/').at(-1), input = await readJson(request)
        if (!['request_received', 'in_review', 'quoted', 'confirmed', 'completed', 'declined'].includes(input.status) || (input.note && typeof input.note !== 'string') || String(input.note || '').length > 2000) return json(response, 400, { error: 'Choose a valid booking status and note.' })
        const result = db.prepare('UPDATE bookings SET status = ?, admin_note_encrypted = ? WHERE id = ?').run(input.status, input.note ? encrypt(input.note) : null, id)
        return json(response, result.changes ? 200 : 404, { updated: Boolean(result.changes) })
      }
      if (request.method === 'PATCH' && /^\/api\/admin\/inquiries\/[\w-]+$/.test(url.pathname)) {
        const id = url.pathname.split('/').at(-1), input = await readJson(request)
        if (!['new', 'in_review', 'quoted', 'active', 'declined'].includes(input.status)) return json(response, 400, { error: 'Choose a valid membership status.' })
        const result = db.prepare('UPDATE inquiries SET status = ? WHERE id = ? AND kind = \'fan-club\'').run(input.status, id)
        return json(response, result.changes ? 200 : 404, { updated: Boolean(result.changes) })
      }
    }

    return json(response, 404, { error: 'Not found.' })
  } catch (error) {
    if (response.headersSent) return response.end()
    json(response, error.status || 500, { error: error.status ? error.message : 'Something went wrong. Please try again.' })
  }
})

server.listen(port, process.env.API_HOST || '127.0.0.1', () => {
  const address = server.address()
  console.log(`Storefront API listening at http://${process.env.API_HOST || '127.0.0.1'}:${typeof address === 'object' ? address.port : port}`)
})

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { db.close(); server.close(() => process.exit(0)) })

export { db, server }
