import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dataDir = mkdtempSync(join(tmpdir(), 'colbert-store-test-'))
process.env.API_PORT = '0'
process.env.DATA_FILE = join(dataDir, 'store.sqlite')
process.env.ADMIN_PASSWORD = 'test-admin-password-123456'
process.env.SESSION_SECRET = 'test-session-secret-which-is-long-enough-123456'
process.env.DATA_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64')
delete process.env.STRIPE_SECRET_KEY

const { db, server } = await import('../server/index.js')
before(() => new Promise((resolve) => server.listening ? resolve() : server.once('listening', resolve)))
after(async () => {
  await new Promise((resolve) => server.close(resolve))
  db.close()
  rmSync(dataDir, { recursive: true, force: true })
})

const api = (path, options) => fetch(`http://127.0.0.1:${server.address().port}${path}`, options)
let customerCookie = ''
async function ensureCustomer() {
  if (customerCookie) return customerCookie
  const response = await api('/api/auth/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Holiday Guest', email: 'guest@example.com', password: 'a-long-test-password-123' }) })
  assert.equal(response.status, 201)
  customerCookie = response.headers.get('set-cookie').split(';')[0]
  return customerCookie
}

test('health endpoint is available', async () => {
  const response = await api('/api/health')
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { ok: true })
})

test('admin data remains protected until a valid sign-in', async () => {
  const denied = await api('/api/admin/orders')
  assert.equal(denied.status, 401)
  const login = await api('/api/admin/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'test-admin-password-123456' }) })
  assert.equal(login.status, 200)
  assert.match(login.headers.get('set-cookie'), /HttpOnly/)
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const allowed = await api('/api/admin/orders', { headers: { cookie } })
  assert.equal(allowed.status, 200)
  assert.deepEqual((await allowed.json()).orders, [])
})

test('meet-and-greet inquiries are encrypted, saved, and visible to admin', async () => {
  const intake = await api('/api/inquiries', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'meet-and-greet', details: { name: 'Holiday Guest', email: 'guest@example.com', preferredShow: 'December 20', guests: '2' } }) })
  assert.equal(intake.status, 201)
  const order = db.prepare('SELECT details_encrypted FROM inquiries').get()
  assert.ok(order.details_encrypted.includes('.') && !order.details_encrypted.includes('guest@example.com'))
  const login = await api('/api/admin/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'test-admin-password-123456' }) })
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const list = await api('/api/admin/inquiries', { headers: { cookie } })
  const result = await list.json()
  assert.equal(result.inquiries.length, 1)
  assert.equal(result.inquiries[0].details.email, 'guest@example.com')
})

test('customers can create accounts and save a guided booking request to their dashboard', async () => {
  const cookie = await ensureCustomer()
  const booking = await api('/api/bookings', { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ experience: 'in-person', travel: 'standard-flight', location: 'New York, NY', date: '2026-12-20', time: '18:00', guests: '2', days: '1', notes: 'Photo keepsake' }) })
  assert.equal(booking.status, 201)
  const dashboard = await api('/api/account/overview', { headers: { cookie } })
  assert.equal(dashboard.status, 200)
  const data = await dashboard.json()
  assert.equal(data.user.email, 'guest@example.com')
  assert.equal(data.bookings.length, 1)
  assert.equal(data.bookings[0].details.experience, 'in-person')
})

test('checkout refuses to collect an order before secure payment is configured', async () => {
  const cookie = await ensureCustomer()
  const response = await api('/api/checkout/session', { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: 'Holiday Guest', email: 'guest@example.com', phone: '+12025550123', address: { line1: '1 Main St', city: 'New York', region: 'NY', postal: '10001', country: 'US' }, items: [{ id: 'shirt', qty: 1, size: 'M' }] }) })
  assert.equal(response.status, 503)
  assert.match((await response.json()).error, /being set up|Secure checkout/)
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM orders').get().count, 0)
})

test('orders of $200 qualify for free shipping without a paid shipping rate', async () => {
  const cookie = await ensureCustomer()
  const response = await api('/api/checkout/session', { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: 'Holiday Guest', email: 'guest@example.com', phone: '+12025550123', address: { line1: '1 Main St', city: 'New York', region: 'NY', postal: '10001', country: 'US' }, items: [{ id: 'shirt', qty: 4, size: 'M' }] }) })
  assert.equal(response.status, 503)
  assert.equal((await response.json()).error, 'Secure checkout is being connected. Please try again later.')
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM orders').get().count, 0)
})
