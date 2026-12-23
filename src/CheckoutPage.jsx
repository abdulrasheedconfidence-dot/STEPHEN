import { useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, ChevronDown, LockKeyhole, ShieldCheck, ShoppingBag } from 'lucide-react'
import { countries } from './countries.js'
import CryptoPayment from './CryptoPayment.jsx'
import { apiFetch } from './supabase.js'
import { cryptoMethodList } from './cryptoWallets.js'

const dollars = (value) => `$${value.toFixed(2)}`

export default function CheckoutPage({ cart, user, onAccount, onBack, onPaid }) {
  const [step, setStep] = useState(1)
  const [country, setCountry] = useState('US')
  const [paymentMethod, setPaymentMethod] = useState('bitcoin')
  const [delivery, setDelivery] = useState({ phone: '', line1: '', line2: '', city: '', region: '', postal: '' })
  const [error, setError] = useState('')
  const [creatingOrder, setCreatingOrder] = useState(false)
  const [order, setOrder] = useState(null)
  const [proofSubmitted, setProofSubmitted] = useState(false)
  const deliveryForm = useRef(null)
  const subtotal = cart.reduce((sum, item) => sum + item.price * item.qty, 0)
  const physicalSubtotal = cart.filter((item) => item.id !== 'premium-membership').reduce((sum, item) => sum + item.price * item.qty, 0)
  const hasShippingQuote = physicalSubtotal === 0 || physicalSubtotal >= 200

  const update = (field) => (event) => setDelivery((current) => ({ ...current, [field]: event.target.value }))
  const continueToPayment = () => {
    if (!deliveryForm.current?.reportValidity()) return
    setError(''); setStep(2)
  }

  async function createOrder() {
    if (!hasShippingQuote) { setError('The shipping price for physical orders under $200 has not been set yet. Your team needs to confirm it before payment.'); return }
    setCreatingOrder(true); setError('')
    const payload = {
      phone: delivery.phone,
      address: physicalSubtotal ? { ...delivery, country } : {},
      paymentMethod,
      items: cart.map(({ id, qty, size }) => ({ id, qty, size })),
    }
    try {
      const response = await apiFetch('/api/checkout/crypto-order', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
      const rawResponse = await response.text()
      let result = null
      try { result = rawResponse ? JSON.parse(rawResponse) : null } catch { }
      if (!result || typeof result !== 'object') throw new Error(`Checkout could not reach its order service (HTTP ${response.status}). Your order was not confirmed. Please try again after the latest Vercel deployment is ready.`)
      if (!response.ok) throw new Error(result.error || 'The order could not be created.')
      if (!result.reference || !Number.isInteger(result.amountCents)) throw new Error('The order service did not return an order reference. No payment screen was opened; please try again.')
      setOrder(result); setStep(4)
    } catch (issue) { setError(issue.message || 'The order could not be created.') } finally { setCreatingOrder(false) }
  }

  if (!user) return <main className="checkout-page checkout-auth-required"><div className="account-auth-card"><span className="handwritten-kicker">Your bag is saved</span><h1>Sign in to<br /><em>check out.</em></h1><p>Create an account or sign in so you can track this order in your customer dashboard.</p><button className="button button-red" onClick={onAccount}>SIGN IN OR CREATE ACCOUNT <ArrowRight size={15} /></button><button className="checkout-back-link" onClick={onBack}><ArrowLeft size={14} /> BACK TO THE SHOP</button></div></main>

  if (proofSubmitted) return <main className="order-success-page"><div className="order-success-card payment-progress-card"><span className="confirmation-mark"><ShieldCheck /></span><span className="handwritten-kicker">Payment proof received</span><h1>Your order is<br /><em>in progress.</em></h1><p>Your screenshot is with the team for manual payment review. The order is not marked paid until the transfer is verified.</p><strong className="progress-amount">Order amount {dollars(order.amountCents / 100)} USD</strong><small>ORDER {order.reference?.slice(0, 8).toUpperCase()}</small><button className="button button-red" onClick={() => { onPaid?.(); onBack() }}>BACK TO THE SHOP <ArrowRight size={15} /></button></div></main>

  return <main className="checkout-page">
    <div className="checkout-topline"><button onClick={onBack}><ArrowLeft size={14} /> BACK TO THE SHOP</button><span><LockKeyhole size={13} /> CHECKOUT</span></div>
    <div className="checkout-layout"><section className="checkout-main"><span className="handwritten-kicker">Almost wrapped</span><h1>{step === 1 ? <>Delivery <em>details.</em></> : step === 2 ? <>Choose your <em>payment.</em></> : step === 3 ? <>Review your <em>order.</em></> : <>Make your <em>payment.</em></>}</h1>
      <div className="checkout-progress-label"><span>STEP 0{Math.min(step, 4)} OF 04</span><div><i style={{ width: `${Math.min(step, 4) * 25}%` }} /></div><span>{['DELIVERY', 'PAYMENT', 'REVIEW', 'TRANSFER'][Math.min(step, 4) - 1]}</span></div>
      {step === 1 ? <><p className="checkout-lede">Where should we send the physical items in your bag?</p><form className="checkout-form-page" ref={deliveryForm} onSubmit={(event) => event.preventDefault()}>
        <div className="checkout-section-title"><span>01</span><h2>Contact information</h2></div><div className="checkout-fields"><label className="checkout-wide">Full name<input name="name" autoComplete="name" value={user.name} readOnly required maxLength="120" /></label><label>Email address<input name="email" autoComplete="email" type="email" value={user.email} readOnly required maxLength="254" /></label><label>Phone number<input name="phone" autoComplete="tel" type="tel" value={delivery.phone} onChange={update('phone')} required maxLength="40" /></label></div>
        {cart.some((item) => item.id !== 'premium-membership') ? <><div className="checkout-section-title address-title"><span>02</span><h2>Shipping address</h2></div><div className="checkout-fields"><label className="checkout-wide">Country or region<span className="checkout-select-wrap"><select name="country" value={country} onChange={(event) => setCountry(event.target.value)} required>{countries.map(({ code, name }) => <option value={code} key={code}>{name}</option>)}</select><ChevronDown size={15} /></span></label><label className="checkout-wide">Address<input name="line1" autoComplete="address-line1" value={delivery.line1} onChange={update('line1')} required maxLength="180" /></label><label className="checkout-wide">Apartment, suite, etc. <span className="optional">OPTIONAL</span><input name="line2" autoComplete="address-line2" value={delivery.line2} onChange={update('line2')} maxLength="180" /></label><label>City<input name="city" autoComplete="address-level2" value={delivery.city} onChange={update('city')} required maxLength="100" /></label><label>State, province, or region<input name="region" autoComplete="address-level1" value={delivery.region} onChange={update('region')} required maxLength="100" /></label><label>ZIP or postal code<input name="postal" autoComplete="postal-code" value={delivery.postal} onChange={update('postal')} required maxLength="24" /></label></div></> : <p className="checkout-digital-note">Your bag contains a digital fan club membership, so a shipping address is not needed.</p>}
        <div className="checkout-step-actions"><button type="button" className="checkout-back-link" onClick={onBack}><ArrowLeft size={14} /> BACK TO BAG</button><button className="button button-red checkout-continue" type="button" onClick={continueToPayment}>CONTINUE <ArrowRight size={15} /></button></div>
      </form></> : step === 2 ? <><p className="checkout-lede">Choose a coin and network for your transfer.</p><fieldset className="crypto-options checkout-crypto-options" aria-label="Cryptocurrency payment method"><legend>Payment method</legend>{cryptoMethodList.map((method) => <label className={`crypto-option ${paymentMethod === method.id ? 'selected' : ''}`} key={method.id}><input type="radio" name="paymentMethod" value={method.id} checked={paymentMethod === method.id} onChange={() => setPaymentMethod(method.id)} /><span className={`crypto-symbol ${method.id}`}>{method.symbol}</span><span className="crypto-copy"><b>{method.name}</b><small>{method.network}</small></span><span className="crypto-radio" aria-hidden="true" /></label>)}</fieldset><div className="checkout-security-note"><ShieldCheck size={17} /><span>Transfers are reviewed manually. Sending crypto does not itself confirm an order.</span></div><div className="checkout-step-actions"><button type="button" className="checkout-back-link" onClick={() => setStep(1)}><ArrowLeft size={14} /> DELIVERY</button><button className="button button-red checkout-continue" type="button" onClick={() => setStep(3)}>REVIEW ORDER <ArrowRight size={15} /></button></div></> : step === 3 ? <><p className="checkout-lede">Check the items and payment method before continuing.</p><div className="checkout-review-card"><h2>Contact</h2><p>{user.name}<br />{user.email}<br />{delivery.phone}</p>{physicalSubtotal > 0 && <p>{delivery.line1}{delivery.line2 ? `, ${delivery.line2}` : ''}<br />{delivery.city}, {delivery.region} {delivery.postal}<br />{countries.find((item) => item.code === country)?.name}</p>}<button type="button" onClick={() => setStep(1)}>EDIT</button></div><div className="checkout-review-card"><h2>Payment method</h2><p><b>{cryptoMethodList.find((method) => method.id === paymentMethod)?.name}</b><br />{cryptoMethodList.find((method) => method.id === paymentMethod)?.network}</p><button type="button" onClick={() => setStep(2)}>EDIT</button></div><div className="checkout-review-card"><h2>Order total</h2><p>{cart.map((item) => `${item.qty} × ${item.name}${item.size ? ` (${item.size})` : ''}`).join(' · ')}<br /><b>{dollars(subtotal)} USD before tax</b></p></div>{!hasShippingQuote && <p className="checkout-error" role="status">Shipping for physical orders below $200 needs a quote before payment.</p>}{error && <p className="checkout-error" role="alert">{error}</p>}<div className="checkout-step-actions"><button type="button" className="checkout-back-link" onClick={() => setStep(2)}><ArrowLeft size={14} /> PAYMENT</button><button className="button button-red checkout-continue" type="button" onClick={createOrder} disabled={creatingOrder || !hasShippingQuote}>{creatingOrder ? 'PREPARING…' : 'CONTINUE TO PAYMENT'} <ArrowRight size={15} /></button></div></> : <CryptoPayment type="order" id={order.reference} method={paymentMethod} amountCents={order.amountCents} onComplete={() => setProofSubmitted(true)} />}
    </section><aside className="checkout-summary"><span className="section-overline">YOUR HOLIDAY BAG</span><h2>Order summary</h2><div className="checkout-lines">{cart.map((item) => <div className="checkout-line" key={item.key}><div className="checkout-line-image"><img src={item.image} alt="" /><b>{item.qty}</b></div><div><strong>{item.name}</strong>{item.size && <small>Size {item.size}</small>}<small>Qty {item.qty}</small></div><b>{dollars(item.price * item.qty)}</b></div>)}</div><div className="checkout-totals"><div><span>Subtotal</span><b>{dollars(subtotal)}</b></div><div><span>Shipping</span><small>{physicalSubtotal === 0 ? 'Digital item' : physicalSubtotal >= 200 ? 'Free' : 'Quote needed'}</small></div><div><span>Tax</span><small>Before tax</small></div><div className="checkout-grand"><span>Order total</span><b>{dollars(subtotal)} <small>USD before tax</small></b></div></div><p className="checkout-summary-note"><ShoppingBag size={14} /> Free shipping on physical orders of $200 or more.</p></aside></div>
  </main>
}
