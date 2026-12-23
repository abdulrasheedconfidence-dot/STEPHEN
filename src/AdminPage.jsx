import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, LogOut, Package, Users, CalendarDays, DollarSign, ShieldCheck } from 'lucide-react'
import { apiFetch } from './supabase.js'

const money = (cents) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100)
const dateTime = (value) => new Date(value).toLocaleString()
const paymentLabel = (value) => ({ crypto: 'Crypto', paypal: 'PayPal', 'bank-transfer': 'Bank or wire transfer', card: 'Card payments' }[value] || value || 'Not selected')

export default function AdminPage({ onHome }) {
  const [configured, setConfigured] = useState(null)
  const [authenticated, setAuthenticated] = useState(false)
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(true)
  const [overview, setOverview] = useState(null)
  const [orders, setOrders] = useState([])
  const [inquiries, setInquiries] = useState([])
  const [bookings, setBookings] = useState([])
  const [customers, setCustomers] = useState([])
  const [bookingNotes, setBookingNotes] = useState({})
  const [proofUrls, setProofUrls] = useState({})

  async function loadDashboard() {
    const [summaryResponse, orderResponse, inquiryResponse, bookingResponse, customerResponse] = await Promise.all([
      apiFetch('/api/admin/overview'), apiFetch('/api/admin/orders'), apiFetch('/api/admin/inquiries'), apiFetch('/api/admin/bookings'), apiFetch('/api/admin/customers'),
    ])
    if ([summaryResponse, orderResponse, inquiryResponse, bookingResponse, customerResponse].some((response) => response.status === 401)) {
      setAuthenticated(false)
      return
    }
    const [summary, orderData, inquiryData, bookingData, customerData] = await Promise.all([summaryResponse.json(), orderResponse.json(), inquiryResponse.json(), bookingResponse.json(), customerResponse.json()])
    setOverview(summary)
    setOrders(orderData.orders || [])
    setInquiries(inquiryData.inquiries || [])
    setBookings(bookingData.bookings || [])
    setCustomers(customerData.customers || [])
  }

  async function updateRecord(path, payload) {
    const response = await apiFetch(path, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
    const result = await response.json()
    if (!response.ok) { setMessage(result.error || 'That update could not be saved.'); return }
    setMessage(result.emailSent === false ? 'Update saved, but the customer email was not sent. Check Resend configuration and Vercel logs.' : result.emailSent ? 'Update saved and customer email sent.' : 'Update saved.')
    await loadDashboard()
  }

  async function loadPaymentProof(recordType, recordId) {
    const key = `${recordType}-${recordId}`
    const response = await apiFetch(`/api/admin/payment-proof?recordType=${recordType}&recordId=${encodeURIComponent(recordId)}`)
    const result = await response.json()
    if (!response.ok) { setMessage(result.error || 'The payment screenshot could not be opened.'); return }
    setProofUrls((current) => ({ ...current, [key]: result.url }))
  }

  useEffect(() => {
    apiFetch('/api/admin/session').then((response) => response.json()).then(async (result) => {
      setConfigured(result.configured)
      setAuthenticated(result.authenticated)
      if (result.authenticated) await loadDashboard()
    }).catch(() => setMessage('The admin service could not be reached. Start the site server and try again.')).finally(() => setLoading(false))
  }, [])

  async function signIn(event) {
    event.preventDefault()
    setMessage('')
    const response = await apiFetch('/api/admin/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password }) })
    const result = await response.json()
    if (!response.ok) { setMessage(result.error || 'Sign-in was unsuccessful.'); return }
    setAuthenticated(true)
    setPassword('')
    try { await loadDashboard() } catch { setMessage('We couldn’t load the admin dashboard.') }
  }

  async function signOut() {
    await apiFetch('/api/admin/logout', { method: 'POST' })
    setAuthenticated(false)
    setOverview(null)
  }

  if (loading) return <main className="admin-page"><p className="admin-loading">Opening the admin area…</p></main>
  if (!configured) return <main className="admin-page"><section className="admin-login"><button className="admin-home-link" onClick={onHome}><ArrowLeft size={14} /> HOLIDAY SHOP</button><ShieldCheck className="admin-shield" /><span className="handwritten-kicker">A private workspace</span><h1>Admin access</h1><p>Admin sign-in is not set up yet. Add the admin password and signing secret to this project’s private Vercel environment variables.</p><details><summary>Setup instructions</summary><ol><li>In Vercel, open Project Settings, then Environment Variables.</li><li>Set <code>ADMIN_PASSWORD</code> to a unique password with at least 16 characters.</li><li>Set <code>ADMIN_SESSION_SECRET</code> to a random secret with at least 32 characters.</li><li>Redeploy and open this page again.</li></ol></details></section></main>
  if (!authenticated) return <main className="admin-page"><form className="admin-login" onSubmit={signIn}><button type="button" className="admin-home-link" onClick={onHome}><ArrowLeft size={14} /> HOLIDAY SHOP</button><ShieldCheck className="admin-shield" /><span className="handwritten-kicker">Private access</span><h1>Admin sign in</h1><p>Sign in to view orders, meet-and-greet requests, and fan club inquiries.</p><label>Admin password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required /></label>{message && <p className="checkout-error" role="alert">{message}</p>}<button className="button button-red" type="submit">SIGN IN <ArrowRight size={14} /></button></form></main>

  return <main className="admin-page"><div className="admin-top"><div><button className="admin-home-link" onClick={onHome}><ArrowLeft size={14} /> HOLIDAY SHOP</button><span className="handwritten-kicker">Your private overview</span><h1>Store <em>dashboard.</em></h1></div><button className="admin-signout" onClick={signOut}><LogOut size={15} /> SIGN OUT</button></div>
    {message && <p className="checkout-error" role="alert">{message}</p>}
    {overview && <div className="admin-stat-grid"><article><span><Package /></span><small>ORDERS</small><b>{overview.orders}</b></article><article><span><DollarSign /></span><small>PAID SALES</small><b>{money(overview.paidCents)}</b></article><article><span><CalendarDays /></span><small>MEET & GREET REQUESTS</small><b>{overview.meetRequests}</b></article><article><span><Users /></span><small>CUSTOMERS</small><b>{overview.customers}</b></article></div>}
    <section className="admin-table-section"><div className="admin-section-heading"><div><span className="section-overline">RECENT ACTIVITY</span><h2>Orders</h2></div><button onClick={() => loadDashboard()}>REFRESH <ArrowRight size={13} /></button></div>{orders.length ? <div className="admin-table-scroll"><table><thead><tr><th>ORDER</th><th>DATE</th><th>CUSTOMER</th><th>ITEMS</th><th>TOTAL</th><th>STATUS / MANAGE</th></tr></thead><tbody>{orders.map((order) => <tr key={order.id}><td>#{order.id.slice(0, 8)}</td><td>{dateTime(order.createdAt)}</td><td>{order.customer.name}<small>{order.customer.email}<br />{order.customer.phone}<br />{order.customer.address.line1}{order.customer.address.line2 ? `, ${order.customer.address.line2}` : ''}<br />{order.customer.address.city}, {order.customer.address.region} {order.customer.address.postal}, {order.customer.address.country}</small></td><td>{order.items.map((item) => <small key={`${item.id}-${item.size}`}>{item.qty} × {item.name}{item.size ? ` (${item.size})` : ''}</small>)}</td><td>{money(order.totalCents)}<small>Pay by: {paymentLabel(order.paymentMethod)}</small></td><td><span className={`order-status ${order.status}`}>{order.status.replace('_', ' ')}</span><select className="admin-status-select" aria-label={`Update order ${order.id.slice(0, 8)} status`} value={order.status} onChange={(event) => updateRecord(`/api/admin/orders/${order.id}`, { status: event.target.value })}>{['payment_pending', 'payment_review', 'awaiting_payment', 'paid', 'fulfilled', 'cancelled', 'refunded', 'expired'].filter((status) => status === order.status || ['paid', 'fulfilled', 'cancelled', 'refunded'].includes(status)).map((status) => <option key={status} value={status}>{status.replace('_', ' ')}</option>)}</select></td></tr>)}</tbody></table></div> : <p className="admin-empty">No orders have been placed yet.</p>}</section>
    <section className="admin-table-section"><div className="admin-section-heading"><div><span className="section-overline">BOOKING WORKSPACE</span><h2>Meet & greet requests</h2></div></div>{bookings.length ? <div className="admin-table-scroll"><table><thead><tr><th>DATE / CUSTOMER</th><th>EXPERIENCE</th><th>PREFERENCES</th><th>STATUS</th><th>TEAM NOTE</th><th>SAVE</th></tr></thead><tbody>{bookings.map((booking) => <tr key={booking.id}><td>{dateTime(booking.createdAt)}<small>{booking.customer.name}<br />{booking.customer.email}</small></td><td>{booking.details.experience?.replaceAll('-', ' ')}<small>{booking.details.travel?.replaceAll('-', ' ')}</small><small>Pay by: {paymentLabel(booking.details.paymentMethod)}</small></td><td>{booking.details.date} · {booking.details.time}<small>{booking.details.location} · {booking.details.guests} guest(s) · {booking.details.days} day(s)</small><small>{booking.details.notes}</small></td><td><select className="admin-status-select" aria-label="Booking status" value={booking.status} onChange={(event) => setBookings((list) => list.map((item) => item.id === booking.id ? { ...item, status: event.target.value } : item))}>{['payment_pending', 'payment_review', 'awaiting_payment', 'request_received', 'in_review', 'quoted', 'confirmed', 'completed', 'declined'].map((status) => <option key={status} value={status}>{status.replaceAll('_', ' ')}</option>)}</select></td><td><input className="admin-note-input" aria-label="Team note" defaultValue={booking.adminNote} onChange={(event) => setBookingNotes((notes) => ({ ...notes, [booking.id]: event.target.value }))} placeholder="Quote or follow-up note" /></td><td><button className="admin-save-button" onClick={() => updateRecord(`/api/admin/bookings/${booking.id}`, { status: booking.status, note: bookingNotes[booking.id] ?? booking.adminNote })}>SAVE</button></td></tr>)}</tbody></table></div> : <p className="admin-empty">No meet-and-greet requests yet.</p>}</section>
    <section className="admin-table-section"><div className="admin-section-heading"><div><span className="section-overline">CUSTOMER ENQUIRIES</span><h2>Meet & greet and fan club</h2></div><button onClick={() => loadDashboard()}>REFRESH <ArrowRight size={13} /></button></div>{inquiries.length ? <div className="admin-table-scroll"><table><thead><tr><th>TYPE</th><th>RECEIVED</th><th>CONTACT</th><th>REQUEST DETAILS</th><th>STATUS</th></tr></thead><tbody>{inquiries.map((inquiry) => <tr key={inquiry.id}><td>{inquiry.kind === 'meet-and-greet' ? 'Meet & greet' : 'Fan club'}</td><td>{dateTime(inquiry.createdAt)}</td><td>{inquiry.details.name}<small>{inquiry.details.email}{inquiry.details.phone ? <><br />{inquiry.details.phone}</> : null}</small></td><td><pre>{JSON.stringify(Object.fromEntries(Object.entries(inquiry.details).filter(([key]) => !['name', 'email', 'phone'].includes(key))), null, 2)}</pre></td><td>{inquiry.kind === 'fan-club' ? <select className="admin-status-select" aria-label="Fan card status" value={inquiry.status} onChange={(event) => updateRecord(`/api/admin/inquiries/${inquiry.id}`, { status: event.target.value })}>{['new', 'in_review', 'quoted', 'active', 'declined'].map((status) => <option key={status} value={status}>{status.replaceAll('_', ' ')}</option>)}</select> : <span className="order-status new">{inquiry.status}</span>}</td></tr>)}</tbody></table></div> : <p className="admin-empty">No new requests yet.</p>}</section>
    <section className="admin-table-section"><div className="admin-section-heading"><div><span className="section-overline">CUSTOMER DIRECTORY</span><h2>Accounts and fan cards</h2></div></div>{customers.length ? <div className="admin-table-scroll"><table><thead><tr><th>CUSTOMER</th><th>JOINED</th><th>ORDERS</th><th>BOOKINGS</th><th>FAN CARD</th></tr></thead><tbody>{customers.map((customer) => <tr key={customer.id}><td>{customer.name}<small>{customer.email}</small></td><td>{dateTime(customer.createdAt)}</td><td>{customer.orderCount}</td><td>{customer.bookingCount}</td><td>{customer.fanCardStatus}</td></tr>)}</tbody></table></div> : <p className="admin-empty">No customer accounts yet.</p>}</section>
    <section className="admin-table-section"><div className="admin-section-heading"><div><span className="section-overline">MANUAL PAYMENT REVIEW</span><h2>Previous payment proof archive</h2></div><button onClick={() => loadDashboard()}>REFRESH <ArrowRight size={13} /></button></div>{[...orders.filter((order) => order.hasPaymentProof).map((order) => ({ id: order.id, type: 'order', label: 'Order', method: order.paymentMethod, amount: order.totalCents, createdAt: order.createdAt, status: order.status })), ...bookings.filter((booking) => booking.details.paymentProofPath).map((booking) => ({ id: booking.id, type: 'booking', label: 'Meet & greet', method: booking.details.paymentMethod, amount: booking.details.priceCents, createdAt: booking.createdAt, status: booking.status }))].length ? <div className="admin-table-scroll"><table><thead><tr><th>TYPE / REFERENCE</th><th>DATE</th><th>METHOD</th><th>AMOUNT</th><th>STATUS</th><th>SCREENSHOT</th></tr></thead><tbody>{[...orders.filter((order) => order.hasPaymentProof).map((order) => ({ id: order.id, type: 'order', label: 'Order', method: order.paymentMethod, amount: order.totalCents, createdAt: order.createdAt, status: order.status })), ...bookings.filter((booking) => booking.details.paymentProofPath).map((booking) => ({ id: booking.id, type: 'booking', label: 'Meet & greet', method: booking.details.paymentMethod, amount: booking.details.priceCents, createdAt: booking.createdAt, status: booking.status }))].map((proof) => { const key = `${proof.type}-${proof.id}`; return <tr key={key}><td>{proof.label} #{proof.id.slice(0, 8)}</td><td>{dateTime(proof.createdAt)}</td><td>{proof.method || 'Crypto'}</td><td>{proof.amount ? money(proof.amount) : 'Quote required'}</td><td><span className={`order-status ${proof.status}`}>{proof.status.replaceAll('_', ' ')}</span></td><td>{proofUrls[key] ? <a className="admin-proof-link" href={proofUrls[key]} target="_blank" rel="noreferrer">OPEN SCREENSHOT</a> : <button className="admin-save-button" onClick={() => loadPaymentProof(proof.type, proof.id)}>VIEW SCREENSHOT</button>}</td></tr> })}</tbody></table></div> : <p className="admin-empty">Previously submitted payment screenshots appear here for reference. New payment requests are handled by email.</p>}</section>
    <p className="admin-private-note"><ShieldCheck size={14} /> Customer contact and shipping information is encrypted in the database and shown only after admin sign-in. Payment screenshots stay in private storage.</p>
  </main>
}

export function OrderSuccessPage({ onHome, onPaid }) {
  const [status, setStatus] = useState('checking')
  useEffect(() => {
    const sessionId = new URLSearchParams(window.location.search).get('session_id')
    if (!sessionId) { setStatus('pending'); return }
    apiFetch(`/api/checkout/verify?session_id=${encodeURIComponent(sessionId)}`).then((response) => response.json()).then((result) => { setStatus(result.status === 'paid' ? 'paid' : 'pending'); if (result.status === 'paid') onPaid?.() }).catch(() => setStatus('pending'))
  }, [onPaid])
  return <main className="order-success-page"><div className="order-success-card"><span className="handwritten-kicker">A note from the holiday shop</span><h1>{status === 'paid' ? 'Your order is on its way.' : status === 'checking' ? 'Checking your order…' : 'We’re checking on your order.'}</h1><p>{status === 'paid' ? 'Your payment is confirmed. Keep an eye on your email for your receipt and delivery updates.' : status === 'checking' ? 'Please give us a moment to confirm your payment.' : 'If you completed payment, your confirmation will arrive by email shortly. You can contact the shop if you need help.'}</p><button className="button button-red" onClick={onHome}>BACK TO THE SHOP <ArrowRight size={15} /></button></div></main>
}
