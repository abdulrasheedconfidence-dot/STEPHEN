import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

export const supabaseConfigured = Boolean(url && publishableKey)
export const supabase = supabaseConfigured
  ? createClient(url, publishableKey)
  : null

export function customerFromAuthUser(user) {
  if (!user) return null
  return {
    id: user.id,
    name: user.user_metadata?.full_name || user.email?.split('@')[0] || 'Customer',
    email: user.email || '',
  }
}

export async function apiFetch(path, options = {}) {
  const sessionResult = await supabase?.auth.getSession()
  const token = sessionResult?.data?.session?.access_token
  const headers = new Headers(options.headers || {})
  if (token) headers.set('authorization', `Bearer ${token}`)
  return fetch(path, { ...options, headers })
}
