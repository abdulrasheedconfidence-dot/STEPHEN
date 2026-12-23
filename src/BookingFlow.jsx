import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, CalendarDays, Check, Clock3, MapPin, Plane, Video } from 'lucide-react'
import { apiFetch } from './supabase.js'
import CryptoPayment from './CryptoPayment.jsx'
import { cryptoMethodList } from './cryptoWallets.js'

const HOLIDAY_BOOKING_CUTOFF = new Date('2026-12-26T00:00:00+01:00')
const HOLIDAY_LAST_DATE = '2026-12-25'
const options = [
  { id: 'in-person', title: 'In-person meet & greet', copy: 'Meet in person with a standard flight or private-jet package.', icon: MapPin },
  { id: 'zoom-interview', title: 'Zoom meeting', copy: 'A private virtual conversation or interview · $599.', icon: Video },
  { id: 'holiday-experience', title: 'Christmas holiday', copy: 'A limited holiday experience. Booking closes December 25.', icon: CalendarDays },
]
const times = [
  ['09:00', '9:00 AM'], ['10:30', '10:30 AM'], ['12:00', '12:00 PM'],
  ['13:30', '1:30 PM'], ['15:00', '3:00 PM'], ['16:30', '4:30 PM'],
]
const localToday = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}
const dollars = (value) => `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const readableDate = (date) => date ? new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : 'Choose a date'
const tripEndDate = (date, days) => { if (!date) return ''; const end = new Date(`${date}T12:00:00`); end.setDate(end.getDate() + days - 1); return `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}` }
const formatCountdown = (milliseconds) => {
  if (milliseconds <= 0) return 'Holiday booking is closed for this season.'
  const days = Math.floor(milliseconds / 86_400_000)
  const hours = Math.floor((milliseconds % 86_400_000) / 3_600_000)
  const minutes = Math.floor((milliseconds % 3_600_000) / 60_000)
  return `Booking closes in ${days}d ${hours}h ${minutes}m`
}

export default function BookingFlow({ user, onAccount }) {
  const [step, setStep] = useState(1)
  const [experience, setExperience] = useState('')
  const [travel, setTravel] = useState('')
  const [date, setDate] = useState('')
  const [time, setTime] = useState('')
  const [message, setMessage] = useState('')
  const [reference, setReference] = useState('')
  const [bookingId, setBookingId] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('bitcoin')
  const [proofSubmitted, setProofSubmitted] = useState(false)
  const [sending, setSending] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const holidayAvailable = now < HOLIDAY_BOOKING_CUTOFF
  const holidayOption = options.find((option) => option.id === 'holiday-experience')
  const selectedExperience = options.find((option) => option.id === experience)
  const days = travel === 'private-jet' ? 3 : 1
  const bookingPrice = experience === 'zoom-interview' ? 599 : travel === 'private-jet' ? 15000 : travel === 'standard-flight' ? 5000 : null
  const bookingEndDate = tripEndDate(date, days)

  async function submit(event) {
    event.preventDefault(); setSending(true); setMessage('')
    const form = new FormData(event.currentTarget)
    const details = Object.fromEntries(form.entries())
    details.experience = experience
    details.date = date
    details.time = time
    details.endDate = bookingEndDate
    details.days = String(days)
    details.travel = experience === 'zoom-interview' ? 'not-applicable' : travel
    details.priceUsd = bookingPrice
    details.paymentMethod = paymentMethod
    try {
      const response = await apiFetch('/api/bookings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(details) })
      const rawResponse = await response.text()
      let result = null
      try { result = rawResponse ? JSON.parse(rawResponse) : null } catch { }
      if (!result || typeof result !== 'object') {
        throw new Error(`The booking service returned no usable response (HTTP ${response.status}). Your booking was not confirmed. Please refresh and try again; if this keeps happening, the site administrator needs to check the Vercel function logs.`)
      }
      if (!response.ok) throw new Error(result.error || 'We could not save your booking.')
      if (!result.reference) throw new Error('The booking service did not return a booking reference, so the wallet screen was not opened. Please try again.')
      setReference(result.reference); setBookingId(result.reference); setStep(4)
    } catch (error) { setMessage(error.message) } finally { setSending(false) }
  }

  const progressStep = step === 4 ? 3 : step
  if (proofSubmitted) return <div className="booking-flow booking-flow-complete"><div className="booking-confirmation"><span className="confirmation-mark"><Check /></span><span className="step-kicker">PAYMENT PROOF RECEIVED</span><h3>Your booking is<br /><em>in progress.</em></h3><p>The team is reviewing your screenshot and will confirm the booking after checking payment and availability.</p><b className="progress-amount">Booking amount {dollars(bookingPrice)} USD</b><small>BOOKING REFERENCE {reference.slice(0, 8).toUpperCase()}</small></div></div>

  return <div className="booking-flow">
    <div className="booking-flow-top"><div><span>MEET & GREET BOOKING</span><b>0{progressStep} <i>/ 03</i></b></div><div className="booking-progress"><span style={{ width: `${progressStep / 3 * 100}%` }} /></div></div>
    {!user ? <div className="booking-signin"><h3>Start with your account.</h3><p>Sign in or create an account to save your booking and track it in your customer dashboard.</p><button className="button button-red" onClick={onAccount}>SIGN IN OR CREATE ACCOUNT <ArrowRight size={18} /></button></div>
      : step === 1 ? <div className="booking-step"><span className="step-kicker">01 · EXPERIENCE</span><h3>Choose your experience.</h3><div className="experience-option-grid">
        {options.filter((option) => option.id !== 'holiday-experience' || holidayAvailable).map(({ id, title, copy, icon: Icon }) => <button type="button" key={id} className={`experience-option ${experience === id ? 'selected' : ''}`} onClick={() => { setExperience(id); setTravel(''); setDate(''); setTime('') }} aria-pressed={experience === id}><span className="experience-option-icon"><Icon size={23} /></span><span><b>{title}</b><small>{copy}</small>{id === 'holiday-experience' && <small className="holiday-countdown">{formatCountdown(HOLIDAY_BOOKING_CUTOFF.getTime() - now)}</small>}</span>{experience === id && <Check className="experience-option-check" size={20} />}</button>)}
        {!holidayAvailable && <div className="booking-price-note" role="status">{holidayOption.title} bookings are closed for this season. Please choose an in-person or Zoom meeting.</div>}
      </div><button className="button button-red booking-next" disabled={!experience} onClick={() => setStep(2)}>CHOOSE DATE & PACKAGE <ArrowRight size={18} /></button></div>
      : step === 2 ? <div className="booking-step"><span className="step-kicker">02 · PACKAGE & DATES</span><h3>{experience === 'zoom-interview' ? 'Choose your Zoom time.' : experience === 'holiday-experience' ? 'Choose your holiday package.' : 'Choose your meet & greet package.'}</h3>
        {experience === 'zoom-interview' ? <div className="booking-price-summary"><span>ZOOM MEETING</span><b>$599.00 USD</b><small>One private Zoom conversation. Payment is collected by crypto and reviewed by the team.</small></div> : <div className="booking-travel-options">
          <button type="button" className={`booking-travel-option ${travel === 'standard-flight' ? 'selected' : ''}`} onClick={() => { setTravel('standard-flight'); setDate(''); setTime('') }} aria-pressed={travel === 'standard-flight'}><span className="experience-option-icon"><Plane size={23} /></span><span><b>Standard flight · 1 day</b><small>{experience === 'holiday-experience' ? 'Holiday package with standard travel' : 'Meet-and-greet package with standard travel'}</small></span><strong>$5,000.00</strong></button>
          <button type="button" className={`booking-travel-option ${travel === 'private-jet' ? 'selected' : ''}`} onClick={() => { setTravel('private-jet'); setDate(''); setTime('') }} aria-pressed={travel === 'private-jet'}><span className="experience-option-icon"><Plane size={23} /></span><span><b>Private jet · 3 days</b><small>Three-day travel experience</small></span><strong>$15,000.00</strong></button>
        </div>}
        {experience === 'holiday-experience' && <p className="holiday-countdown-banner" role="status">{formatCountdown(HOLIDAY_BOOKING_CUTOFF.getTime() - now)} · Last bookable date: December 25, 2026.</p>}
        <p className="booking-step-intro">Choose the date and time you prefer. The team checks availability before confirming.</p>
        <label className="booking-date-field"><span><CalendarDays size={20} /> {experience === 'zoom-interview' ? 'Meeting date' : travel === 'private-jet' ? 'Start date · 3-day experience' : 'Preferred date'}</span><input type="date" value={date} min={localToday()} max={experience === 'holiday-experience' ? travel === 'private-jet' ? '2026-12-23' : HOLIDAY_LAST_DATE : undefined} onChange={(event) => { setDate(event.target.value); setTime('') }} required /></label>
        {date && travel === 'private-jet' && <div className="booking-date-range"><span>End date</span><b>{readableDate(bookingEndDate)}</b></div>}
        <div className="booking-time-heading"><span><Clock3 size={19} /> Preferred time</span><small>{date ? readableDate(date) : 'Choose a date first'}</small></div><div className="booking-time-grid">{times.map(([value, label]) => <button type="button" key={value} disabled={!date} className={time === value ? 'selected' : ''} onClick={() => setTime(value)} aria-pressed={time === value}>{label}</button>)}</div>
        <div className="booking-step-actions"><button type="button" className="booking-prev" onClick={() => setStep(1)}><ArrowLeft size={18} /> BACK</button><button className="button button-red" disabled={!date || !time || (experience !== 'zoom-interview' && !travel)} onClick={() => setStep(3)}>REVIEW BOOKING <ArrowRight size={18} /></button></div>
      </div>
      : step === 3 ? <form className="booking-step" onSubmit={submit}><span className="step-kicker">03 · REVIEW & PAYMENT</span><h3>Check your booking details.</h3><div className="booking-review-card"><div><span>{selectedExperience?.title} {travel ? `· ${travel === 'private-jet' ? 'Private jet' : 'Standard flight'}` : ''}</span><b>{readableDate(date)}{travel === 'private-jet' ? ` – ${readableDate(bookingEndDate)}` : ''} · {times.find(([value]) => value === time)?.[1]}</b></div><button type="button" onClick={() => setStep(2)}>EDIT</button></div>
        <div className="booking-price-summary"><span>BOOKING PRICE</span><b>{dollars(bookingPrice)} USD</b><small>The team verifies your transfer and date availability before confirming the booking.</small></div>
        <div className="booking-fields"><label>{experience === 'zoom-interview' ? 'Your time zone' : 'Preferred location'}<input name="location" required maxLength="180" placeholder={experience === 'zoom-interview' ? 'e.g. Africa/Lagos' : 'City, state or country'} /></label><label>Number of guests<select name="guests" required defaultValue="1">{Array.from({ length: 20 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1} {i === 0 ? 'person' : 'people'}</option>)}</select></label><label className="booking-wide">Phone number for follow-up<input name="phone" type="tel" autoComplete="tel" required maxLength="40" /></label><label className="booking-wide">Notes for the team<textarea name="notes" rows="3" maxLength="1500" placeholder="A show you have in mind, accessibility needs, or keepsake ideas…" /></label></div>
        <fieldset className="crypto-options booking-crypto-options" aria-label="Cryptocurrency payment method"><legend>Choose payment method</legend>{cryptoMethodList.map((method) => <label className={`crypto-option ${paymentMethod === method.id ? 'selected' : ''}`} key={method.id}><input type="radio" name="paymentMethod" value={method.id} checked={paymentMethod === method.id} onChange={() => setPaymentMethod(method.id)} /><span className={`crypto-symbol ${method.id}`}>{method.symbol}</span><span className="crypto-copy"><b>{method.name}</b><small>{method.network}</small></span><span className="crypto-radio" aria-hidden="true" /></label>)}</fieldset>
        <label className="booking-acknowledge"><input type="checkbox" required /><span>I understand my booking is not confirmed until the team verifies payment and availability.</span></label>{message && <p className="checkout-error" role="alert">{message}</p>}
        <div className="booking-step-actions"><button type="button" className="booking-prev" onClick={() => setStep(2)}><ArrowLeft size={18} /> CHANGE DATE</button><button className="button button-red" type="submit" disabled={sending}>{sending ? 'PREPARING…' : <>CONTINUE TO PAYMENT <ArrowRight size={18} /></>}</button></div>
      </form>
      : <CryptoPayment type="booking" id={bookingId} method={paymentMethod} amountCents={bookingPrice * 100} onComplete={() => setProofSubmitted(true)} />}
  </div>
}
