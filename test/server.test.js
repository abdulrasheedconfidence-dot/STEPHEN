import assert from 'node:assert/strict'
import { test } from 'node:test'

process.env.ADMIN_PASSWORD = 'test-admin-password-123456'
process.env.ADMIN_SESSION_SECRET = 'test-admin-session-secret-that-is-long-enough'
process.env.SUPABASE_URL = 'https://example.supabase.co'
process.env.SUPABASE_SECRET_KEY = 'test-secret-key'

const { default: handler } = await import('../api/[...path].js')

async function call(path, options = {}) {
  const request = new Request(`https://store.example${path}`, options)
  const result = await handler.fetch(request)
  return { result, data: await result.json() }
}

test('health endpoint reports deployment configuration without exposing secrets', async () => {
  const { result, data } = await call('/api/health')
  assert.equal(result.status, 200)
  assert.deepEqual(data, { ok: true, supabaseConfigured: true, stripeConfigured: false })
})

test('admin endpoints require a signed session', async () => {
  const { result, data } = await call('/api/admin/orders')
  assert.equal(result.status, 401)
  assert.equal(data.error, 'Please sign in to view the admin area.')
})

test('admin sign-in sets an HTTP-only session cookie', async () => {
  const { result, data } = await call('/api/admin/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: process.env.ADMIN_PASSWORD }),
  })
  assert.equal(result.status, 200)
  assert.deepEqual(data, { ok: true })
  assert.match(result.headers.get('set-cookie'), /HttpOnly/)
  assert.match(result.headers.get('set-cookie'), /SameSite=Strict/)
})

test('admin sign-in rejects an incorrect password', async () => {
  const { result, data } = await call('/api/admin/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: 'incorrect-password' }),
  })
  assert.equal(result.status, 401)
  assert.equal(data.error, 'That password didn’t match.')
})
