import { createClient } from '@supabase/supabase-js'
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual, randomUUID } from 'node:crypto'

const products = {
  shirt: { name: 'Damn Good Holidays Tee', price: 5000, wearable: true },
  sweater: { name: 'Krusty Krab Holiday Crewneck', price: 5000, wearable: true },
  'cathedral-mug': { name: 'Cathedral Window Mug', price: 2500, wearable: false },
  'late-show-mug': { name: 'The Late Show Mug', price: 2500, wearable: false },
  'premium-membership': { name: 'Premium Fan Club Membership', price: 89900, wearable: false },
}
const sizes = new Set(['S', 'M', 'L', 'XL', 'XXL'])
const freeShippingThresholdCents = 20_000
let cryptoPriceCache = { expiresAt: 0, prices: null, updatedAt: null }

class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status }
}

function response(status, data, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers },
  })
}

function clients() {
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new ApiError(503, 'Supabase is not connected yet. Add the Supabase server environment variables in Vercel.')
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } })
}

async function body(request) {
  const raw = await request.text()
  if (raw.length > 65_536) throw new ApiError(413, 'Request is too large.')
  try { return raw ? JSON.parse(raw) : {} } catch { throw new ApiError(400, 'Please check the submitted information.') }
}

function validText(value, max = 180) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max
}

function encryptionKey() {
  let key
  try { key = Buffer.from(process.env.DATA_ENCRYPTION_KEY || '', 'base64') } catch { }
  if (key?.length !== 32) throw new ApiError(503, 'Secure data storage is not configured. Add DATA_ENCRYPTION_KEY in Vercel.')
  return key
}

function encrypt(value) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv)
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()])
  return [iv.toString('base64'), cipher.getAuthTag().toString('base64'), encrypted.toString('base64')].join('.')
}

function decrypt(value) {
  const [iv, tag, ciphertext] = value.split('.')
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64'))
  decipher.setAuthTag(Buffer.from(tag, 'base64'))
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64')), decipher.final()]).toString('utf8'))
}

function cookie(request, name) {
  return (request.headers.get('cookie') || '').split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1) || ''
}

function adminConfigured() {
  return (process.env.ADMIN_PASSWORD || '').length >= 16 && (process.env.ADMIN_SESSION_SECRET || '').length >= 32
}

function signedAdminSession(expiry) {
  return `${expiry}.${createHmac('sha256', process.env.ADMIN_SESSION_SECRET).update(String(expiry)).digest('base64url')}`
}

function isAdmin(request) {
  if (!adminConfigured()) return false
  const [expiryText, signature] = decodeURIComponent(cookie(request, 'admin_session')).split('.')
  const expiry = Number(expiryText)
  if (!expiry || expiry < Date.now() || !signature) return false
  const expected = createHmac('sha256', process.env.ADMIN_SESSION_SECRET).update(String(expiry)).digest()
  const actual = Buffer.from(signature, 'base64url')
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

async function customer(request, supabase) {
  const token = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) return null
  const { data, error } = await supabase.auth.getUser(token)
  if (error || !data.user) return null
  const user = data.user
  return { id: user.id, name: user.user_metadata?.full_name || user.email?.split('@')[0] || 'Customer', email: user.email || '' }
}

async function requireCustomer(request, supabase) {
  const user = await customer(request, supabase)
  if (!user) throw new ApiError(401, 'Please sign in to continue.')
  return user
}

function siteOrigin() {
  return (process.env.PUBLIC_BASE_URL || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '')).replace(/\/$/, '')
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character])
}

async function sendResendEmail({ to, subject, text, title, paragraphs = [], ctaLabel, ctaUrl }) {
  const key = process.env.RESEND_API_KEY
  const from = process.env.NOTIFICATION_FROM
  if (!key || !from || !to) return false
  const origin = siteOrigin()
  const safeTitle = escapeHtml(title || subject)
  const safeParagraphs = paragraphs.map((paragraph) => `<p style="font:16px/1.65 Arial,sans-serif;color:#43504a;margin:0 0 14px">${escapeHtml(paragraph)}</p>`).join('')
  const button = ctaLabel && ctaUrl ? `<p style="margin:24px 0"><a href="${escapeHtml(ctaUrl)}" style="background:#8e2632;color:#fff;padding:13px 18px;text-decoration:none;font:bold 13px Arial,sans-serif">${escapeHtml(ctaLabel)}</a></p>` : ''
  const html = `<div style="background:#f6f2e8;padding:30px 14px"><div style="max-width:560px;margin:auto;background:#fffdf7;border-top:4px solid #173a32;padding:28px"><p style="font:bold 11px Arial,sans-serif;letter-spacing:2px;color:#173a32">A COLBERT CHRISTMAS</p><h1 style="font:600 30px Georgia,serif;color:#173a32;margin:20px 0">${safeTitle}</h1>${safeParagraphs}${button}<p style="font:12px/1.6 Arial,sans-serif;color:#77796f">This message was sent by the A Colbert Christmas website.</p>${origin ? `<p style="font:12px Arial,sans-serif"><a href="${escapeHtml(origin)}" style="color:#173a32">Visit the holiday shop</a></p>` : ''}</div></div>`
  try {
    const result = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ from, to: [to], subject, text, html }) })
    if (!result.ok) console.error('[email] Resend rejected an email', { status: result.status, to, subject })
    return result.ok
  } catch (error) {
    console.error('[email] Resend request failed', { to, subject, message: error?.message })
    return false
  }
}

async function notifyInbox(kind, details, reference) {
  const to = process.env.NOTIFICATION_EMAIL
  if (!to) return false
  const subject = kind === 'meet-and-greet' ? 'New Colbert Christmas meet-and-greet request' : 'New Colbert Nation fan club inquiry'
  const text = [`Reference: ${reference}`, `Request type: ${kind}`, `Name: ${details.name}`, `Email: ${details.email}`, details.phone ? `Phone: ${details.phone}` : '', ...Object.entries(details).filter(([name]) => !['name', 'email', 'phone'].includes(name)).map(([name, value]) => `${name}: ${value}`)].filter(Boolean).join('\n')
  return sendResendEmail({ to, subject, title: 'A new request arrived', paragraphs: [`Reference: ${reference}`, `Type: ${kind}`, `Customer: ${details.name} (${details.email})`, 'Open the admin workspace to review details.'], ctaLabel: 'OPEN ADMIN', ctaUrl: `${siteOrigin()}/admin`, text })
}

async function getCryptoPrices() {
  if (cryptoPriceCache.prices && cryptoPriceCache.expiresAt > Date.now()) return cryptoPriceCache
  const result = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,tether&vs_currencies=usd&include_last_updated_at=true', { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8000) })
  if (!result.ok) throw new ApiError(503, 'Live cryptocurrency rates are temporarily unavailable. Refresh the quote in a moment.')
  const data = await result.json()
  const prices = { bitcoin: Number(data.bitcoin?.usd), ethereum: Number(data.ethereum?.usd), usdt: Number(data.tether?.usd) }
  if (Object.values(prices).some((price) => !Number.isFinite(price) || price <= 0)) throw new ApiError(503, 'Live cryptocurrency rates are temporarily unavailable. Refresh the quote in a moment.')
  const updatedAt = Math.min(...['bitcoin', 'ethereum', 'tether'].map((coin) => Number(data[coin]?.last_updated_at) || Math.floor(Date.now() / 1000))) * 1000
  cryptoPriceCache = { prices, updatedAt, expiresAt: Date.now() + 30_000 }
  return cryptoPriceCache
}

async function notifyPaymentProof(recordType, reference, details, amountCents) {
  const methodNames = { bitcoin: 'Bitcoin', ethereum: 'Ethereum', usdt: 'USDT on Ethereum (ERC-20)' }
  const label = recordType === 'booking' ? 'meet-and-greet booking' : 'store order'
  const adminEmail = process.env.NOTIFICATION_EMAIL
  const cryptoQuoteLine = details.quotedCryptoAmount ? `Approximate quote at upload: ${details.quotedCryptoAmount} ${details.paymentMethod === 'bitcoin' ? 'BTC' : details.paymentMethod === 'ethereum' ? 'ETH' : 'USDT'} (1 coin = $${Number(details.quoteRateUsd).toLocaleString('en-US')} USD).` : ''
  const adminNotice = adminEmail ? sendResendEmail({ to: adminEmail, subject: `Payment proof submitted · ${label}`, title: 'Payment proof needs review', paragraphs: [`A customer uploaded payment proof for ${label} ${reference}.`, `Customer: ${details.name} (${details.email})`, `Method: ${methodNames[details.paymentMethod] || details.paymentMethod}`, `Amount: $${(amountCents / 100).toFixed(2)} USD`, cryptoQuoteLine, details.transactionHash ? `Transaction ID: ${details.transactionHash}` : 'No transaction ID was provided.', 'The payment is still pending until you review it in the admin workspace.'], ctaLabel: 'REVIEW PAYMENT PROOF', ctaUrl: `${siteOrigin()}/admin`, text: `Payment proof submitted for ${label} ${reference}.\nCustomer: ${details.name} (${details.email})\nMethod: ${methodNames[details.paymentMethod] || details.paymentMethod}\nAmount: $${(amountCents / 100).toFixed(2)} USD\n${cryptoQuoteLine}\n${details.transactionHash ? `Transaction ID: ${details.transactionHash}` : 'No transaction ID provided.'}` }) : Promise.resolve(false)
  const customerNotice = sendResendEmail({ to: details.email, subject: `We received your ${recordType === 'booking' ? 'booking' : 'order'} payment proof`, title: 'Your payment proof is with the team', paragraphs: [`We received the payment screenshot for your ${label}.`, `Reference: ${reference}`, `Amount submitted: $${(amountCents / 100).toFixed(2)} USD`, cryptoQuoteLine, 'The team will review the transfer and update you when it has been checked. This email is not a payment or booking confirmation.'], text: `We received your payment screenshot. Reference: ${reference}. Amount: $${(amountCents / 100).toFixed(2)} USD. ${cryptoQuoteLine} The team will review it. This is not a payment or booking confirmation.` })
  const [adminSent, customerSent] = await Promise.all([adminNotice, customerNotice])
  return { adminSent, customerSent }
}

async function stripeCustomer(contact, address) {
  const form = new URLSearchParams({ name: contact.name, email: contact.email, phone: contact.phone })
  for (const prefix of ['address', 'shipping[address]']) {
    for (const [field, value] of Object.entries({ line1: address.line1, line2: address.line2, city: address.city, state: address.region, postal_code: address.postal, country: address.country })) {
      if (value) form.set(`${prefix}[${field}]`, value)
    }
  }
  form.set('shipping[name]', contact.name)
  form.set('shipping[phone]', contact.phone)
  const result = await fetch('https://api.stripe.com/v1/customers', { method: 'POST', headers: { authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, 'content-type': 'application/x-www-form-urlencoded' }, body: form })
  const data = await result.json()
  if (!result.ok || !data.id) throw new ApiError(502, 'We couldn’t prepare secure checkout. Please try again.')
  return data.id
}

async function stripeCheckout(orderId, stripeCustomerId, country, lines, subtotalCents, origin) {
  if (!process.env.STRIPE_SECRET_KEY) throw new ApiError(503, 'Secure checkout is being connected. Please try again later.')
  let shippingRates = {}
  try { shippingRates = JSON.parse(process.env.STRIPE_SHIPPING_RATE_IDS || '{}') } catch { }
  const freeShipping = subtotalCents >= freeShippingThresholdCents
  if (!freeShipping && !shippingRates[country]) throw new ApiError(503, 'Shipping for this country is being set up. Please contact the shop for help.')
  if (process.env.STRIPE_AUTOMATIC_TAX_ENABLED !== 'true') throw new ApiError(503, 'Secure checkout is being connected. Please try again later.')
  const form = new URLSearchParams()
  form.set('mode', 'payment')
  form.set('success_url', `${origin}/order-success?session_id={CHECKOUT_SESSION_ID}`)
  form.set('cancel_url', `${origin}/checkout?cancelled=1`)
  form.set('customer', stripeCustomerId)
  form.set('customer_update[name]', 'auto')
  form.set('customer_update[address]', 'auto')
  form.set('customer_update[shipping]', 'auto')
  form.set('customer_update[phone]', 'auto')
  form.set('billing_address_collection', 'auto')
  form.set('shipping_address_collection[allowed_countries][]', country)
  if (freeShipping) {
    form.set('shipping_options[0][shipping_rate_data][type]', 'fixed_amount')
    form.set('shipping_options[0][shipping_rate_data][fixed_amount][amount]', '0')
    form.set('shipping_options[0][shipping_rate_data][fixed_amount][currency]', 'usd')
    form.set('shipping_options[0][shipping_rate_data][display_name]', 'Free shipping')
  } else form.set('shipping_options[0][shipping_rate]', shippingRates[country])
  form.set('automatic_tax[enabled]', 'true')
  form.set('client_reference_id', orderId)
  form.set('metadata[orderId]', orderId)
  form.set('payment_intent_data[metadata][orderId]', orderId)
  lines.forEach((line, index) => {
    form.set(`line_items[${index}][price_data][currency]`, 'usd')
    form.set(`line_items[${index}][price_data][unit_amount]`, String(line.price))
    form.set(`line_items[${index}][price_data][product_data][name]`, line.size ? `${line.name} — size ${line.size}` : line.name)
    form.set(`line_items[${index}][quantity]`, String(line.qty))
  })
  const result = await fetch('https://api.stripe.com/v1/checkout/sessions', { method: 'POST', headers: { authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, 'content-type': 'application/x-www-form-urlencoded' }, body: form })
  const session = await result.json()
  if (!result.ok || !session.url || !session.id) throw new ApiError(502, 'We couldn’t open secure checkout. Please try again.')
  return session
}

function stripeSignatureValid(raw, header, secret) {
  const fields = Object.fromEntries((header || '').split(',').map((part) => part.split('=')))
  const timestamp = Number(fields.t)
  if (!timestamp || Math.abs(Date.now() / 1000 - timestamp) > 300) return false
  const expected = createHmac('sha256', secret).update(`${timestamp}.${raw}`).digest()
  return (header || '').split(',').filter((part) => part.startsWith('v1=')).some((part) => {
    const actual = Buffer.from(part.slice(3), 'hex')
    return actual.length === expected.length && timingSafeEqual(actual, expected)
  })
}

function assertDb(result) {
  if (result.error) throw new Error(result.error.message || 'Database request failed.')
  return result.data
}

export async function handleRequest(request) {
  const url = new URL(request.url)
  const forwardedPath = url.searchParams.get('__route')
  const path = forwardedPath
    ? `/api/${forwardedPath.replace(/^\/+/, '')}`
    : url.pathname
  try {
    if (request.method === 'GET' && path === '/api/health') {
      return response(200, { ok: true, supabaseConfigured: Boolean(process.env.SUPABASE_URL && (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY)), stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY) })
    }
    if (request.method === 'GET' && path === '/api/crypto-quote') {
      const method = url.searchParams.get('method') || ''
      const amountCents = Number(url.searchParams.get('amountCents'))
      if (!['bitcoin', 'ethereum', 'usdt'].includes(method) || !Number.isSafeInteger(amountCents) || amountCents < 1 || amountCents > 100_000_000) throw new ApiError(400, 'Choose a valid coin and payment amount.')
      const quote = await getCryptoPrices()
      const rateUsd = quote.prices[method]
      const cryptoAmount = amountCents / 100 / rateUsd
      return response(200, { method, currency: method === 'bitcoin' ? 'BTC' : method === 'ethereum' ? 'ETH' : 'USDT', amountCents, rateUsd, cryptoAmount, updatedAt: new Date(quote.updatedAt).toISOString(), source: 'CoinGecko' })
    }
    if (request.method === 'GET' && path === '/api/admin/session') return response(200, { configured: adminConfigured(), authenticated: isAdmin(request) })
    if (request.method === 'POST' && path === '/api/admin/login') {
      if (!adminConfigured()) throw new ApiError(503, 'Set ADMIN_PASSWORD and ADMIN_SESSION_SECRET in Vercel before using admin access.')
      const input = await body(request)
      const actual = Buffer.from(String(input.password || '')), expected = Buffer.from(process.env.ADMIN_PASSWORD)
      if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new ApiError(401, 'That password didn’t match.')
      const expires = Date.now() + 8 * 60 * 60_000
      const secure = process.env.NODE_ENV === 'production' ? '; Secure' : ''
      return response(200, { ok: true }, { 'set-cookie': `admin_session=${signedAdminSession(expires)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${secure}` })
    }
    if (request.method === 'POST' && path === '/api/admin/logout') return response(200, { ok: true }, { 'set-cookie': 'admin_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' })

    const supabase = clients()

    if (request.method === 'GET' && path === '/api/auth/session') {
      const user = await customer(request, supabase)
      return response(200, { user })
    }

    if (request.method === 'GET' && path === '/api/account/overview') {
      const user = await requireCustomer(request, supabase)
      const [orderResult, bookingResult, inquiryResult] = await Promise.all([
        supabase.from('orders').select('id,created_at,status,currency,total_cents,items').eq('user_id', user.id).order('created_at', { ascending: false }),
        supabase.from('bookings').select('id,created_at,status,details_encrypted,admin_note_encrypted').eq('user_id', user.id).order('created_at', { ascending: false }),
        supabase.from('inquiries').select('id,created_at,status').eq('user_id', user.id).eq('kind', 'fan-club').order('created_at', { ascending: false }).limit(1),
      ])
      const orders = assertDb(orderResult) || []
      const bookings = assertDb(bookingResult) || []
      const memberships = assertDb(inquiryResult) || []
      return response(200, {
        user,
        orders: orders.map((row) => ({ id: row.id, createdAt: row.created_at, status: row.status, currency: row.currency, totalCents: row.total_cents, items: row.items })),
        bookings: bookings.map((row) => ({ id: row.id, createdAt: row.created_at, status: row.status, details: decrypt(row.details_encrypted), adminNote: row.admin_note_encrypted ? decrypt(row.admin_note_encrypted) : '' })),
        fanCard: memberships[0] ? { status: memberships[0].status, requestedAt: memberships[0].created_at } : null,
      })
    }

    if (request.method === 'POST' && path === '/api/bookings') {
      const user = await requireCustomer(request, supabase)
      const details = await body(request)
      const experiences = new Set(['in-person', 'zoom-interview', 'holiday-experience'])
      const travel = new Set(['standard-flight', 'private-jet', 'not-applicable'])
      const guests = Number(details.guests), days = Number(details.days)
      const lagosDate = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map((part) => [part.type, part.value]))
      const todayInLagos = `${lagosDate.year}-${lagosDate.month}-${lagosDate.day}`
      const validDate = /^\d{4}-\d{2}-\d{2}$/.test(details.date || '') && !Number.isNaN(Date.parse(`${details.date}T00:00:00Z`)) && details.date >= todayInLagos
      const validTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(details.time || '')
      const expectedDays = details.travel === 'private-jet' ? 3 : 1
      const expectedPriceCents = details.experience === 'zoom-interview' ? 59_900 : details.travel === 'private-jet' ? 1_500_000 : details.travel === 'standard-flight' ? 500_000 : null
      const expectedEnd = new Date(`${details.date}T12:00:00Z`)
      if (Number.isFinite(expectedEnd.getTime())) expectedEnd.setUTCDate(expectedEnd.getUTCDate() + expectedDays - 1)
      const expectedEndDate = Number.isFinite(expectedEnd.getTime()) ? expectedEnd.toISOString().slice(0, 10) : ''
      const validTravel = details.experience === 'zoom-interview' ? details.travel === 'not-applicable' : ['standard-flight', 'private-jet'].includes(details.travel)
      const holidayOpen = new Date() < new Date('2026-12-26T00:00:00+01:00')
      const validHolidayWindow = details.experience !== 'holiday-experience' || (holidayOpen && details.endDate <= '2026-12-25')
      if (!experiences.has(details.experience) || !travel.has(details.travel) || !validTravel || !validHolidayWindow || !validText(details.location, 180) || !validDate || !validTime || !Number.isInteger(guests) || guests < 1 || guests > 20 || days !== expectedDays || details.endDate !== expectedEndDate) throw new ApiError(400, details.experience === 'holiday-experience' && !validHolidayWindow ? 'Christmas holiday bookings are only available through December 25, 2026.' : 'Complete the experience, travel package, dates, time, location, and guest count.')
      const id = randomUUID()
      const payload = { ...details, priceCents: expectedPriceCents, currency: 'USD', name: user.name, email: user.email }
      if (!['crypto', 'paypal', 'bank-transfer', 'card'].includes(details.paymentMethod)) throw new ApiError(400, 'Choose a preferred payment method.')
      assertDb(await supabase.from('bookings').insert({ id, user_id: user.id, status: 'awaiting_payment', details_encrypted: encrypt(payload) }))
      const emailSent = await notifyInbox('meet-and-greet', payload, id)
      return response(201, { received: true, reference: id, emailSent, amountCents: expectedPriceCents })
    }

    if (request.method === 'POST' && ['/api/checkout/order', '/api/checkout/crypto-order'].includes(path)) {
      const user = await requireCustomer(request, supabase)
      const input = await body(request)
      if (!validText(input.phone, 40) || !['crypto', 'paypal', 'bank-transfer', 'card'].includes(input.paymentMethod)) throw new ApiError(400, 'Enter a phone number and choose a preferred payment method.')
      if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 20) throw new ApiError(400, 'Your bag is empty or has too many line items.')
      const hasPhysicalItem = input.items.some((item) => item.id !== 'premium-membership')
      const address = input.address || {}
      if (hasPhysicalItem && (!validText(address.line1) || !validText(address.city) || !validText(address.region) || !validText(address.postal, 24) || !/^[A-Z]{2}$/.test(address.country || ''))) throw new ApiError(400, 'Complete all required shipping address fields.')
      const lines = input.items.map((item) => {
        const product = products[item.id], qty = Number(item.qty)
        if (!product || !Number.isInteger(qty) || qty < 1 || qty > 10 || (product.wearable && !sizes.has(item.size))) throw new ApiError(400, 'A product, size, or quantity in your bag is no longer valid.')
        return { id: item.id, name: product.name, size: product.wearable ? item.size : '', price: product.price, qty }
      })
      const subtotalCents = lines.reduce((sum, line) => sum + line.price * line.qty, 0)
      const physicalSubtotalCents = lines.filter((line) => line.id !== 'premium-membership').reduce((sum, line) => sum + line.price * line.qty, 0)
      const shippingCents = physicalSubtotalCents > 0 && physicalSubtotalCents < freeShippingThresholdCents ? 1_900 : 0
      const totalCents = subtotalCents + shippingCents
      const id = randomUUID()
      const customerDetails = { name: user.name, email: user.email, phone: input.phone.trim(), address, paymentMethod: input.paymentMethod, subtotalCents, shippingCents, totalCents }
      assertDb(await supabase.from('orders').insert({ id, user_id: user.id, status: 'awaiting_payment', currency: 'USD', total_cents: totalCents, items: lines, customer_encrypted: encrypt(customerDetails) }))
      return response(201, { received: true, reference: id, subtotalCents, shippingCents, amountCents: totalCents, currency: 'USD' })
    }

    if (request.method === 'POST' && path === '/api/payment-proof') {
      const user = await requireCustomer(request, supabase)
      const form = await request.formData()
      const recordType = String(form.get('recordType') || '')
      const recordId = String(form.get('recordId') || '')
      const paymentMethod = String(form.get('paymentMethod') || '')
      const transactionHash = String(form.get('transactionHash') || '').trim()
      const file = form.get('file')
      if (!['order', 'booking'].includes(recordType) || !/^[0-9a-f-]{36}$/i.test(recordId) || !['bitcoin', 'ethereum', 'usdt'].includes(paymentMethod)) throw new ApiError(400, 'Payment proof details are incomplete.')
      if (!file || typeof file.arrayBuffer !== 'function' || file.size < 1 || file.size > 4 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new ApiError(400, 'Choose a PNG, JPG, or WebP screenshot up to 4 MB.')
      if (transactionHash.length > 180) throw new ApiError(400, 'The transaction ID is too long.')
      const quoteRateUsd = Number(form.get('quoteRateUsd'))
      const quotedCryptoAmount = Number(form.get('quotedCryptoAmount'))
      const quoteUpdatedAt = String(form.get('quoteUpdatedAt') || '')
      const validQuote = Number.isFinite(quoteRateUsd) && quoteRateUsd > 0 && Number.isFinite(quotedCryptoAmount) && quotedCryptoAmount > 0 && !Number.isNaN(Date.parse(quoteUpdatedAt))
      const table = recordType === 'order' ? 'orders' : 'bookings'
      const encryptedColumn = recordType === 'order' ? 'customer_encrypted' : 'details_encrypted'
      const selectColumns = recordType === 'order' ? `id,user_id,status,total_cents,${encryptedColumn}` : `id,user_id,status,${encryptedColumn}`
      const query = await supabase.from(table).select(selectColumns).eq('id', recordId).eq('user_id', user.id).maybeSingle()
      const row = assertDb(query)
      if (!row) throw new ApiError(404, 'That payment request could not be found.')
      if (row.status !== 'payment_pending') throw new ApiError(409, 'Payment proof has already been submitted or this request is no longer awaiting payment.')
      const contentTypeExtensions = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }
      const storagePath = `${user.id}/${recordType}/${recordId}/${randomUUID()}.${contentTypeExtensions[file.type]}`
      const upload = await supabase.storage.from('payment-proofs').upload(storagePath, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: false })
      if (upload.error) throw new ApiError(503, 'The screenshot upload service is not ready. Please try again later.')
      const record = decrypt(row[encryptedColumn])
      const updatedRecord = { ...record, paymentMethod, transactionHash, ...(validQuote ? { quoteRateUsd, quotedCryptoAmount, quoteUpdatedAt } : {}), paymentProofPath: storagePath, paymentProofUploadedAt: new Date().toISOString() }
      assertDb(await supabase.from(table).update({ status: 'payment_review', [encryptedColumn]: encrypt(updatedRecord) }).eq('id', recordId).eq('user_id', user.id))
      const amountCents = recordType === 'order' ? row.total_cents : record.priceCents || 0
      const emails = await notifyPaymentProof(recordType, recordId, updatedRecord, amountCents)
      return response(201, { received: true, status: 'payment_review', notifications: emails })
    }

    if (request.method === 'POST' && path === '/api/checkout/session') {
      const user = await requireCustomer(request, supabase)
      const input = await body(request)
      if (!validText(input.name, 120) || !validText(input.email, 254) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email) || !validText(input.phone, 40)) throw new ApiError(400, 'Enter your name, a valid email, and a phone number.')
      const address = input.address || {}
      if (!validText(address.line1) || !validText(address.city) || !validText(address.region) || !validText(address.postal, 24) || !/^[A-Z]{2}$/.test(address.country || '')) throw new ApiError(400, 'Complete all required shipping address fields.')
      if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 20) throw new ApiError(400, 'Your bag is empty or has too many line items.')
      const lines = input.items.map((item) => {
        const product = products[item.id], qty = Number(item.qty)
        if (!product || !Number.isInteger(qty) || qty < 1 || qty > 10 || (product.wearable && !sizes.has(item.size))) throw new ApiError(400, 'A product, size, or quantity in your bag is no longer valid.')
        return { id: item.id, name: product.name, size: product.wearable ? item.size : '', price: product.price, qty }
      })
      const subtotalCents = lines.reduce((sum, line) => sum + line.price * line.qty, 0)
      const shippingRates = (() => { try { return JSON.parse(process.env.STRIPE_SHIPPING_RATE_IDS || '{}') } catch { return {} } })()
      if (!process.env.STRIPE_SECRET_KEY || (subtotalCents < freeShippingThresholdCents && !shippingRates[address.country]) || process.env.STRIPE_AUTOMATIC_TAX_ENABLED !== 'true') throw new ApiError(503, subtotalCents < freeShippingThresholdCents && !shippingRates[address.country] ? 'Shipping for this country is being set up. Please contact the shop for help.' : 'Secure checkout is being connected. Please try again later.')
      const id = randomUUID()
      const stripeCustomerId = await stripeCustomer({ name: user.name, email: user.email, phone: input.phone.trim() }, address)
      const origin = process.env.PUBLIC_BASE_URL || url.origin
      const session = await stripeCheckout(id, stripeCustomerId, address.country, lines, subtotalCents, origin)
      assertDb(await supabase.from('orders').insert({ id, user_id: user.id, status: 'awaiting_payment', currency: 'USD', total_cents: subtotalCents, items: lines, customer_encrypted: encrypt({ name: user.name, email: user.email, phone: input.phone.trim(), address }), stripe_session_id: session.id }))
      return response(200, { checkoutUrl: session.url })
    }

    if (request.method === 'GET' && path === '/api/checkout/verify') {
      const sessionId = url.searchParams.get('session_id') || ''
      if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId) || !process.env.STRIPE_SECRET_KEY) return response(400, { status: 'pending' })
      const result = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, { headers: { authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}` } })
      const session = await result.json()
      if (!result.ok) return response(502, { status: 'pending' })
      if (session.payment_status === 'paid') {
        await supabase.from('orders').update({ status: 'paid', ...(Number.isInteger(session.amount_total) ? { total_cents: session.amount_total } : {}), ...(session.currency ? { currency: session.currency.toUpperCase() } : {}) }).eq('id', session.metadata?.orderId || session.client_reference_id).eq('stripe_session_id', sessionId)
        return response(200, { status: 'paid' })
      }
      return response(200, { status: 'pending' })
    }

    if (request.method === 'POST' && path === '/api/inquiries') {
      const input = await body(request)
      const kind = input.kind, details = input.details || {}
      if (!['meet-and-greet', 'fan-club'].includes(kind) || !validText(details.name, 120) || !validText(details.email, 254) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email)) throw new ApiError(400, 'Enter your name and a valid email address.')
      const user = kind === 'fan-club' ? await requireCustomer(request, supabase) : null
      const id = randomUUID()
      assertDb(await supabase.from('inquiries').insert({ id, kind, status: 'new', details_encrypted: encrypt(details), user_id: user?.id || null }))
      const emailSent = await notifyInbox(kind, details, id)
      return response(201, { received: true, reference: id, emailSent })
    }

    if (request.method === 'POST' && path === '/api/webhooks/stripe') {
      const raw = await request.text()
      if (raw.length > 1_048_576) throw new ApiError(413, 'Webhook payload is too large.')
      const hookSecret = process.env.STRIPE_WEBHOOK_SECRET
      if (!hookSecret || !stripeSignatureValid(raw, request.headers.get('stripe-signature'), hookSecret)) throw new ApiError(400, 'Invalid webhook signature.')
      const event = JSON.parse(raw)
      if (event.type === 'checkout.session.completed' && event.data.object.payment_status === 'paid') {
        const session = event.data.object
        await supabase.from('orders').update({ status: 'paid', ...(Number.isInteger(session.amount_total) ? { total_cents: session.amount_total } : {}), ...(session.currency ? { currency: session.currency.toUpperCase() } : {}) }).eq('id', session.metadata?.orderId || session.client_reference_id).eq('stripe_session_id', session.id)
      } else if (event.type === 'checkout.session.expired') {
        const session = event.data.object
        await supabase.from('orders').update({ status: 'expired' }).eq('id', session.metadata?.orderId || session.client_reference_id).eq('stripe_session_id', session.id).eq('status', 'awaiting_payment')
      }
      await supabase.from('webhook_events').upsert({ id: event.id }, { onConflict: 'id', ignoreDuplicates: true })
      return response(200, { received: true })
    }

    if (path.startsWith('/api/admin/')) {
      if (!isAdmin(request)) throw new ApiError(401, 'Please sign in to view the admin area.')
      if (request.method === 'GET' && path === '/api/admin/payment-proof') {
        const recordType = url.searchParams.get('recordType') || ''
        const recordId = url.searchParams.get('recordId') || ''
        if (!['order', 'booking'].includes(recordType) || !/^[0-9a-f-]{36}$/i.test(recordId)) throw new ApiError(400, 'Choose a valid payment record.')
        const table = recordType === 'order' ? 'orders' : 'bookings'
        const encryptedColumn = recordType === 'order' ? 'customer_encrypted' : 'details_encrypted'
        const result = await supabase.from(table).select(encryptedColumn).eq('id', recordId).maybeSingle()
        const row = assertDb(result)
        if (!row) throw new ApiError(404, 'That payment record could not be found.')
        const details = decrypt(row[encryptedColumn])
        if (!details.paymentProofPath) throw new ApiError(404, 'No payment screenshot has been submitted for this record.')
        const signed = await supabase.storage.from('payment-proofs').createSignedUrl(details.paymentProofPath, 300)
        if (signed.error || !signed.data?.signedUrl) throw new ApiError(503, 'The payment screenshot could not be opened.')
        return response(200, { url: signed.data.signedUrl })
      }
      if (request.method === 'GET' && path === '/api/admin/overview') {
        const [orders, inquiries, bookings, profiles] = await Promise.all([
          supabase.from('orders').select('id,status,total_cents'), supabase.from('inquiries').select('id,kind'), supabase.from('bookings').select('id'), supabase.from('profiles').select('id'),
        ])
        const orderRows = assertDb(orders) || [], inquiryRows = assertDb(inquiries) || []
        return response(200, { orders: orderRows.length, paidCents: orderRows.filter((row) => row.status === 'paid').reduce((sum, row) => sum + row.total_cents, 0), meetRequests: inquiryRows.filter((row) => row.kind === 'meet-and-greet').length + (assertDb(bookings) || []).length, fanClubRequests: inquiryRows.filter((row) => row.kind === 'fan-club').length, customers: (assertDb(profiles) || []).length })
      }
      if (request.method === 'GET' && path === '/api/admin/orders') {
        const rows = assertDb(await supabase.from('orders').select('*').order('created_at', { ascending: false })) || []
        return response(200, { orders: rows.map((row) => { const customerDetails = decrypt(row.customer_encrypted); return { id: row.id, createdAt: row.created_at, status: row.status, currency: row.currency, totalCents: row.total_cents, items: row.items, hasPaymentProof: Boolean(customerDetails.paymentProofPath), paymentMethod: customerDetails.paymentMethod || '', customer: customerDetails } }) })
      }
      if (request.method === 'GET' && path === '/api/admin/inquiries') {
        const rows = assertDb(await supabase.from('inquiries').select('*').order('created_at', { ascending: false })) || []
        return response(200, { inquiries: rows.map((row) => ({ id: row.id, kind: row.kind, createdAt: row.created_at, status: row.status, details: decrypt(row.details_encrypted) })) })
      }
      if (request.method === 'GET' && path === '/api/admin/bookings') {
        const rows = assertDb(await supabase.from('bookings').select('*').order('created_at', { ascending: false })) || []
        const profileIds = [...new Set(rows.map((row) => row.user_id))]
        const profiles = profileIds.length ? (assertDb(await supabase.from('profiles').select('id,full_name,email').in('id', profileIds)) || []) : []
        const byId = new Map(profiles.map((profile) => [profile.id, profile]))
        return response(200, { bookings: rows.map((row) => ({ id: row.id, createdAt: row.created_at, status: row.status, details: decrypt(row.details_encrypted), adminNote: row.admin_note_encrypted ? decrypt(row.admin_note_encrypted) : '', customer: { name: byId.get(row.user_id)?.full_name || '', email: byId.get(row.user_id)?.email || '' } })) })
      }
      if (request.method === 'GET' && path === '/api/admin/customers') {
        const profiles = assertDb(await supabase.from('profiles').select('*').order('created_at', { ascending: false })) || []
        const ids = profiles.map((profile) => profile.id)
        const [orders, bookings, inquiries] = ids.length ? await Promise.all([supabase.from('orders').select('user_id').in('user_id', ids), supabase.from('bookings').select('user_id').in('user_id', ids), supabase.from('inquiries').select('user_id,status').eq('kind', 'fan-club').in('user_id', ids).order('created_at', { ascending: false })]) : [{ data: [] }, { data: [] }, { data: [] }]
        const orderCounts = new Map(), bookingCounts = new Map(), fanStatuses = new Map()
        for (const row of assertDb(orders) || []) orderCounts.set(row.user_id, (orderCounts.get(row.user_id) || 0) + 1)
        for (const row of assertDb(bookings) || []) bookingCounts.set(row.user_id, (bookingCounts.get(row.user_id) || 0) + 1)
        for (const row of assertDb(inquiries) || []) if (!fanStatuses.has(row.user_id)) fanStatuses.set(row.user_id, row.status)
        return response(200, { customers: profiles.map((profile) => ({ id: profile.id, name: profile.full_name, email: profile.email, createdAt: profile.created_at, orderCount: orderCounts.get(profile.id) || 0, bookingCount: bookingCounts.get(profile.id) || 0, fanCardStatus: fanStatuses.get(profile.id) || 'not joined' })) })
      }
      const orderMatch = path.match(/^\/api\/admin\/orders\/([\w-]+)$/)
      if (request.method === 'PATCH' && orderMatch) {
        const input = await body(request)
        if (!['payment_pending', 'payment_review', 'awaiting_payment', 'paid', 'fulfilled', 'cancelled', 'refunded'].includes(input.status)) throw new ApiError(400, 'Choose a valid order status.')
        const old = assertDb(await supabase.from('orders').select('id,user_id,status,total_cents,customer_encrypted').eq('id', orderMatch[1]).maybeSingle())
        if (!old) throw new ApiError(404, 'That order could not be found.')
        assertDb(await supabase.from('orders').update({ status: input.status }).eq('id', orderMatch[1]))
        let emailSent = false
        if (input.status === 'paid' && old.status !== 'paid') {
          const details = decrypt(old.customer_encrypted)
          emailSent = await sendResendEmail({ to: details.email, subject: 'Your Colbert Christmas order payment is approved', title: 'Payment approved', paragraphs: [`Your payment for order ${old.id} has been reviewed and approved.`, `Amount: $${(old.total_cents / 100).toFixed(2)} USD`, 'Your order is now marked paid. The team will follow up with fulfillment details when available.'], ctaLabel: 'VIEW YOUR ACCOUNT', ctaUrl: `${siteOrigin()}/account`, text: `Your payment for order ${old.id} has been reviewed and approved. Amount: $${(old.total_cents / 100).toFixed(2)} USD.` })
        }
        return response(200, { updated: true, emailSent })
      }
      const bookingMatch = path.match(/^\/api\/admin\/bookings\/([\w-]+)$/)
      if (request.method === 'PATCH' && bookingMatch) {
        const input = await body(request)
        if (!['payment_pending', 'payment_review', 'awaiting_payment', 'request_received', 'in_review', 'quoted', 'confirmed', 'completed', 'declined'].includes(input.status) || (input.note && typeof input.note !== 'string') || String(input.note || '').length > 2000) throw new ApiError(400, 'Choose a valid booking status and note.')
        const old = assertDb(await supabase.from('bookings').select('id,status,details_encrypted').eq('id', bookingMatch[1]).maybeSingle())
        if (!old) throw new ApiError(404, 'That booking could not be found.')
        assertDb(await supabase.from('bookings').update({ status: input.status, admin_note_encrypted: input.note ? encrypt(input.note) : null }).eq('id', bookingMatch[1]))
        let emailSent = false
        if (['confirmed', 'declined'].includes(input.status) && old.status !== input.status) {
          const details = decrypt(old.details_encrypted)
          const approved = input.status === 'confirmed'
          emailSent = await sendResendEmail({ to: details.email, subject: approved ? 'Your meet-and-greet booking is approved' : 'An update about your meet-and-greet booking', title: approved ? 'Your booking is confirmed' : 'Booking update', paragraphs: [approved ? `Your meet-and-greet booking (${old.id}) has been approved by the team.` : `The team has updated the status of your meet-and-greet booking (${old.id}).`, `Experience: ${String(details.experience || '').replaceAll('-', ' ')}`, `Date: ${details.date}${details.endDate && details.endDate !== details.date ? ` to ${details.endDate}` : ''}`, `Status: ${input.status}`, ...(input.note ? [`Team note: ${input.note}`] : [])], ctaLabel: 'VIEW YOUR ACCOUNT', ctaUrl: `${siteOrigin()}/account`, text: `Booking ${old.id}: ${input.status}. Experience: ${details.experience}. Date: ${details.date}${input.note ? `\nTeam note: ${input.note}` : ''}` })
        }
        return response(200, { updated: true, emailSent })
      }
      const inquiryMatch = path.match(/^\/api\/admin\/inquiries\/([\w-]+)$/)
      if (request.method === 'PATCH' && inquiryMatch) {
        const input = await body(request)
        if (!['new', 'in_review', 'quoted', 'active', 'declined'].includes(input.status)) throw new ApiError(400, 'Choose a valid membership status.')
        const result = await supabase.from('inquiries').update({ status: input.status }).eq('id', inquiryMatch[1]).eq('kind', 'fan-club').select('id').maybeSingle()
        if (!assertDb(result)) throw new ApiError(404, 'That fan club inquiry could not be found.')
        return response(200, { updated: true })
      }
    }

    return response(404, { error: 'Not found.' })
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 500
    if (status >= 500) console.error('[api] request failed', { method: request.method, path: new URL(request.url).pathname, name: error?.name, message: error?.message, stack: error?.stack })
    return response(status, { error: error instanceof ApiError ? error.message : 'Something went wrong. Please try again.' })
  }
}

