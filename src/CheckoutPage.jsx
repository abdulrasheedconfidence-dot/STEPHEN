import { useState } from 'react'
import { ArrowLeft, ArrowRight, ChevronDown, LockKeyhole, ShieldCheck, ShoppingBag } from 'lucide-react'
import { countries } from './countries.js'
import { apiFetch } from './supabase.js'

const dollars = (value) => `$${value.toFixed(2)}`

export default function CheckoutPage({ cart, user, onAccount, onBack }) {
  const [country, setCountry] = useState('US')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const subtotal = cart.reduce((sum, item) => sum + item.price * item.qty, 0)

  async function submit(event) {
    event.preventDefault()
    setSubmitting(true)
    setError('')
    const form = new FormData(event.currentTarget)
    const payload = {
      name: form.get('name'),
      email: form.get('email'),
      phone: form.get('phone'),
      address: {
        line1: form.get('line1'), line2: form.get('line2'), city: form.get('city'),
        region: form.get('region'), postal: form.get('postal'), country,
      },
      items: cart.map(({ id, qty, size }) => ({ id, qty, size })),
    }
    try {
      const response = await apiFetch('/api/checkout/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Checkout could not be opened.')
      window.location.assign(result.checkoutUrl)
    } catch (issue) {
      setError(issue.message || 'Checkout could not be opened. Please try again.')
      setSubmitting(false)
    }
  }

  if (!user) return <main className="checkout-page checkout-auth-required"><div className="account-auth-card"><span className="handwritten-kicker">Your bag is saved</span><h1>Sign in to<br /><em>check out.</em></h1><p>Create an account or sign in so you can track this order in your customer dashboard.</p><button className="button button-red" onClick={onAccount}>SIGN IN OR CREATE ACCOUNT <ArrowRight size={15} /></button><button className="checkout-back-link" onClick={onBack}><ArrowLeft size={14} /> BACK TO THE SHOP</button></div></main>

  return <main className="checkout-page">
    <div className="checkout-topline"><button onClick={onBack}><ArrowLeft size={14} /> BACK TO THE SHOP</button><span><LockKeyhole size={13} /> SECURE CHECKOUT</span></div>
    <div className="checkout-layout"><section className="checkout-main"><span className="handwritten-kicker">Almost wrapped</span><h1>Delivery <em>details.</em></h1><p className="checkout-lede">Where should we send your holiday order?</p>
      <form className="checkout-form-page" onSubmit={submit}>
        <div className="checkout-section-title"><span>01</span><h2>Contact information</h2></div>
        <div className="checkout-fields"><label className="checkout-wide">Full name<input name="name" autoComplete="name" value={user.name} readOnly required maxLength="120" /></label><label>Email address<input name="email" autoComplete="email" type="email" value={user.email} readOnly required maxLength="254" /></label><label>Phone number<input name="phone" autoComplete="tel" type="tel" required maxLength="40" /></label></div>
        <div className="checkout-section-title address-title"><span>02</span><h2>Shipping address</h2></div>
        <div className="checkout-fields"><label className="checkout-wide">Country or region<span className="checkout-select-wrap"><select name="country" value={country} onChange={(event) => setCountry(event.target.value)} required>{countries.map(({ code, name }) => <option value={code} key={code}>{name}</option>)}</select><ChevronDown size={15} /></span></label><label className="checkout-wide">Address<input name="line1" autoComplete="address-line1" required maxLength="180" /></label><label className="checkout-wide">Apartment, suite, etc. <span className="optional">OPTIONAL</span><input name="line2" autoComplete="address-line2" maxLength="180" /></label><label>City<input name="city" autoComplete="address-level2" required maxLength="100" /></label><label>State, province, or region<input name="region" autoComplete="address-level1" required maxLength="100" /></label><label>ZIP or postal code<input name="postal" autoComplete="postal-code" required maxLength="24" /></label></div>
        <div className="checkout-security-note"><ShieldCheck size={17} /><span>Your card details are entered on the secure payment page. They are not stored on this site.</span></div>
        {error && <p className="checkout-error" role="alert">{error}</p>}
        <button className="button button-red checkout-continue" type="submit" disabled={submitting || !cart.length}>{submitting ? 'OPENING SECURE CHECKOUT…' : <>CONTINUE TO PAYMENT <ArrowRight size={15} /></>}</button>
      </form>
    </section><aside className="checkout-summary"><span className="section-overline">YOUR HOLIDAY BAG</span><h2>Order summary</h2><div className="checkout-lines">{cart.map((item) => <div className="checkout-line" key={item.key}><div className="checkout-line-image"><img src={item.image} alt="" /><b>{item.qty}</b></div><div><strong>{item.name}</strong>{item.size && <small>Size {item.size}</small>}<small>Qty {item.qty}</small></div><b>{dollars(item.price * item.qty)}</b></div>)}</div><div className="checkout-totals"><div><span>Subtotal</span><b>{dollars(subtotal)}</b></div><div><span>Shipping</span><small>{subtotal >= 200 ? 'Free' : 'Shown at payment'}</small></div><div><span>Tax</span><small>Calculated at payment</small></div><div className="checkout-grand"><span>Merchandise total</span><b>{dollars(subtotal)} <small>USD before tax</small></b></div></div><p className="checkout-summary-note"><ShoppingBag size={14} /> Free shipping on orders of $200 or more. Rates and tax are shown before payment.</p></aside></div>
  </main>
}
