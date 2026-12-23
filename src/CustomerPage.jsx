import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, CalendarDays, CreditCard, LogOut, Package, ShieldCheck, UserRound } from 'lucide-react'
import { apiFetch, customerFromAuthUser, supabase, supabaseConfigured } from './supabase.js'

const money = (cents) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100)
const nice = (value) => String(value || '').replaceAll('_', ' ').replaceAll('-', ' ')

export default function CustomerPage({ onHome, onUser }) {
  const [user, setUser] = useState(null)
  const [data, setData] = useState(null)
  const [mode, setMode] = useState(new URLSearchParams(location.search).get('mode') === 'signup' ? 'signup' : 'login')
  const [busy, setBusy] = useState(true)
  const [message, setMessage] = useState('')
  const [verificationEmail, setVerificationEmail] = useState('')

  async function load() {
    if (!supabaseConfigured || !supabase) {
      setUser(null); setData(null)
      setMessage('Customer sign-in is being connected. Add the Supabase website URL and publishable key to the deployment settings.')
      return
    }
    const { data: { session } } = await supabase.auth.getSession()
    const nextUser = customerFromAuthUser(session?.user)
    setUser(nextUser); onUser?.(nextUser)
    if (nextUser) {
      const response = await apiFetch('/api/account/overview')
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Your account details could not be loaded.')
      setData(result)
    } else setData(null)
  }
  useEffect(() => { load().catch(() => setMessage('The account service could not be reached.')).finally(() => setBusy(false)) }, [])

  async function submit(event) {
    event.preventDefault(); setMessage('')
    const fields = Object.fromEntries(new FormData(event.currentTarget).entries())
    try {
      if (!supabaseConfigured || !supabase) throw new Error('Customer sign-in is not configured yet. Add the Supabase website URL and publishable key to the deployment settings.')
      const result = mode === 'signup'
        ? await supabase.auth.signUp({ email: fields.email, password: fields.password, options: { data: { full_name: fields.name }, emailRedirectTo: `${window.location.origin}/` } })
        : await supabase.auth.signInWithPassword({ email: fields.email, password: fields.password })
      if (result.error) throw result.error
      if (!result.data.session) {
        if (mode === 'signup') setVerificationEmail(fields.email)
        else setMessage('Check your email for the Supabase confirmation link, then sign in here.')
        return
      }
      await load()
    } catch (error) { setMessage(error.message) }
  }
  async function signOut() { await supabase?.auth.signOut(); setUser(null); setData(null); onUser?.(null) }

  if (busy) return <main className="account-page"><p>Opening your account…</p></main>
  if (verificationEmail) return <main className="account-page"><section className="account-auth-card verification-card" aria-labelledby="verify-email-title"><button type="button" className="account-back" onClick={onHome}><ArrowLeft size={14} /> HOLIDAY SHOP</button><span className="verification-mark"><UserRound size={25} /></span><span className="handwritten-kicker">One quick step</span><h1 id="verify-email-title">Check your<br /><em>inbox.</em></h1><p>We sent an account verification link to <strong>{verificationEmail}</strong>. Open it to verify your email. The link will bring you back to the holiday shop.</p><button className="button button-red" type="button" onClick={onHome}>BACK TO THE SHOP <ArrowRight size={14} /></button><button className="account-mode-switch" type="button" onClick={() => { setVerificationEmail(''); setMode('login'); setMessage('') }}>Use a different email or sign in</button></section></main>
  if (!user) return <main className="account-page"><form className="account-auth-card" onSubmit={submit}><button type="button" className="account-back" onClick={onHome}><ArrowLeft size={14} /> HOLIDAY SHOP</button><UserRound size={26} /><span className="handwritten-kicker">Your Colbert Nation account</span><h1>{mode === 'signup' ? 'Join the list.' : 'Welcome back.'}</h1><p>Keep your orders, meet-and-greet requests, and fan club details together.</p>{mode === 'signup' && <label>Your name<input name="name" autoComplete="name" required maxLength="120" /></label>}<label>Email address<input name="email" type="email" autoComplete="email" required maxLength="254" /></label><label>Password<input name="password" type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} minLength={mode === 'signup' ? 12 : 1} required />{mode === 'signup' && <small>Use at least 12 characters.</small>}</label>{message && <p className="checkout-error" role="alert">{message}</p>}<button className="button button-red" type="submit">{mode === 'signup' ? 'CREATE ACCOUNT' : 'SIGN IN'} <ArrowRight size={14} /></button><button className="account-mode-switch" type="button" onClick={() => { setMode(mode === 'signup' ? 'login' : 'signup'); setMessage('') }}>{mode === 'signup' ? 'Already have an account? Sign in' : 'New to the shop? Create an account'}</button></form></main>

  return <main className="account-page account-dashboard"><header className="account-dash-head"><div><button className="account-back" onClick={onHome}><ArrowLeft size={14} /> HOLIDAY SHOP</button><span className="handwritten-kicker">Your Colbert Nation account</span><h1>Hello, <em>{user.name.split(' ')[0]}.</em></h1><p>{user.email}</p></div><button className="admin-signout" onClick={signOut}><LogOut size={14} /> SIGN OUT</button></header>
    <div className="account-card-grid"><section className="account-panel"><h2><Package size={18} /> Your orders</h2>{data?.orders?.length ? data.orders.map((order) => <article className="account-record" key={order.id}><div><b>Order {order.id.slice(0, 8).toUpperCase()}</b><small>{new Date(order.createdAt).toLocaleDateString()} · {order.items.map((i) => `${i.qty} × ${i.name}`).join(', ')}</small></div><span>{money(order.totalCents)} · {nice(order.status)}</span></article>) : <p className="account-empty">Your orders will appear here after checkout.</p>}</section>
    <section className="account-panel"><h2><CalendarDays size={18} /> Meet & greet requests</h2>{data?.bookings?.length ? data.bookings.map((booking) => <article className="account-record" key={booking.id}><div><b>{nice(booking.details.experience)}</b><small>{booking.details.date}{booking.details.endDate && booking.details.endDate !== booking.details.date ? ` – ${booking.details.endDate}` : ''} at {booking.details.time} · {booking.details.location} · {booking.details.guests} guest(s), {booking.details.days} day(s)</small>{booking.details.priceCents ? <small>Package {money(booking.details.priceCents)} USD</small> : null}{booking.adminNote && <small>Team note: {booking.adminNote}</small>}</div><span>{nice(booking.status)}</span></article>) : <p className="account-empty">Your requests and confirmed meetup details will appear here.</p>}</section>
    <section className="account-panel account-fan-card"><h2><CreditCard size={18} /> Premium fan card</h2>{data?.fanCard ? <><b className="fan-card-status">{nice(data.fanCard.status)}</b><p>Your fan club request is saved to your account. The team will share enrollment details with you.</p></> : <><p>Your premium fan club request and card status will appear here.</p><small>No card is active until the fan club confirms enrollment.</small></>}</section></div>
    <p className="account-security"><ShieldCheck size={14} /> Your account details are private. Booking requests are not confirmed until the team contacts you.</p>
  </main>
}
