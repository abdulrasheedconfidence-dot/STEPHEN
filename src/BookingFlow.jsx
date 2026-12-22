import { useState } from 'react'
import { ArrowLeft, ArrowRight, CalendarDays, Check, Clock3, MapPin, Plane, Video } from 'lucide-react'
import { apiFetch } from './supabase.js'

const options = [
  { id: 'in-person', title: 'In-person meet & greet', copy: 'A personal visit, with travel arrangements discussed with the team.', icon: MapPin },
  { id: 'zoom-interview', title: 'Zoom interview', copy: 'A private virtual conversation or interview.', icon: Video },
  { id: 'holiday-experience', title: 'Holiday experience', copy: 'A multi-day trip or celebration shaped around your plans.', icon: CalendarDays },
]
const times = [
  ['09:00', '9:00 AM'], ['10:30', '10:30 AM'], ['12:00', '12:00 PM'],
  ['13:30', '1:30 PM'], ['15:00', '3:00 PM'], ['16:30', '4:30 PM'],
]
const localToday = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}
const readableDate = (date) => date ? new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : 'Choose a date'

export default function BookingFlow({ user, onAccount }) {
  const [step, setStep] = useState(1)
  const [experience, setExperience] = useState('')
  const [date, setDate] = useState('')
  const [time, setTime] = useState('')
  const [message, setMessage] = useState('')
  const [reference, setReference] = useState('')
  const [sending, setSending] = useState(false)
  const selectedExperience = options.find((option) => option.id === experience)

  async function submit(event) {
    event.preventDefault(); setSending(true); setMessage('')
    const form = new FormData(event.currentTarget)
    const details = Object.fromEntries(form.entries())
    details.experience = experience
    details.date = date
    details.time = time
    if (experience === 'zoom-interview') details.travel = 'not-applicable'
    try {
      const response = await apiFetch('/api/bookings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(details) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'We could not save your request.')
      setReference(result.reference); setStep(4)
    } catch (error) { setMessage(error.message) } finally { setSending(false) }
  }

  const progressStep = step === 4 ? 3 : step
  return <div className="booking-flow">
    <div className="booking-flow-top"><div><span>MEET & GREET REQUEST</span><b>0{progressStep} <i>/ 03</i></b></div><div className="booking-progress"><span style={{ width: `${progressStep / 3 * 100}%` }} /></div></div>
    {!user ? <div className="booking-signin"><h3>Start with your account.</h3><p>Sign in or create an account to save the request and track the team’s reply in your customer dashboard.</p><button className="button button-red" onClick={onAccount}>SIGN IN OR CREATE ACCOUNT <ArrowRight size={15} /></button></div> : step === 1 ? <div className="booking-step"><span className="step-kicker">01 · EXPERIENCE</span><h3>What kind of moment<br />do you have in mind?</h3><div className="experience-option-grid">{options.map(({ id, title, copy, icon: Icon }) => <button type="button" key={id} className={`experience-option ${experience === id ? 'selected' : ''}`} onClick={() => setExperience(id)} aria-pressed={experience === id}><span className="experience-option-icon"><Icon size={19} /></span><span><b>{title}</b><small>{copy}</small></span>{experience === id && <Check className="experience-option-check" size={17} />}</button>)}</div><button className="button button-red booking-next" disabled={!experience} onClick={() => setStep(2)}>CHOOSE A DATE <ArrowRight size={15} /></button></div> : step === 2 ? <div className="booking-step"><span className="step-kicker">02 · PREFERRED DATE & TIME</span><h3>When works for you?</h3><p className="booking-step-intro">These are preferences for the team to review, not confirmed appointment slots.</p><label className="booking-date-field"><span><CalendarDays size={16} /> Preferred date</span><input type="date" value={date} min={localToday()} onChange={(event) => { setDate(event.target.value); setTime('') }} required /></label><div className="booking-time-heading"><span><Clock3 size={15} /> Preferred time</span><small>{date ? readableDate(date) : 'Choose a date first'}</small></div><div className="booking-time-grid">{times.map(([value, label]) => <button type="button" key={value} disabled={!date} className={time === value ? 'selected' : ''} onClick={() => setTime(value)} aria-pressed={time === value}>{label}</button>)}</div><div className="booking-step-actions"><button type="button" className="booking-prev" onClick={() => setStep(1)}><ArrowLeft size={14} /> BACK</button><button className="button button-red" disabled={!date || !time} onClick={() => setStep(3)}>REVIEW REQUEST <ArrowRight size={15} /></button></div></div> : step === 3 ? <form className="booking-step" onSubmit={submit}><span className="step-kicker">03 · REVIEW & SEND</span><h3>Tell us a little more.</h3><div className="booking-review-card"><div><span>{selectedExperience?.title}</span><b>{readableDate(date)} · {times.find(([value]) => value === time)?.[1]}</b></div><button type="button" onClick={() => setStep(2)}>EDIT</button></div><div className="booking-fields">
      {experience !== 'zoom-interview' && <label>Travel preference<select name="travel" required defaultValue=""><option value="" disabled>Select an option</option><option value="standard-flight">Standard flight</option><option value="private-jet">Private jet</option><option value="not-applicable">I’ll arrange my own travel</option></select></label>}
      <label>{experience === 'zoom-interview' ? 'Your time zone' : 'Preferred location'}<input name="location" required maxLength="180" placeholder={experience === 'zoom-interview' ? 'e.g. Africa/Lagos' : 'City, state or country'} /></label>
      <label>Number of guests<select name="guests" required defaultValue="1">{Array.from({ length: 20 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1} {i === 0 ? 'person' : 'people'}</option>)}</select></label>
      <label>Duration<select name="days" required defaultValue="1">{[1, 2, 3, 4, 5, 7, 10, 14, 21, 30].map((day) => <option key={day} value={day}>{day} {day === 1 ? 'day' : 'days'}</option>)}</select></label>
      <label className="booking-wide">Phone number for follow-up<input name="phone" type="tel" autoComplete="tel" required maxLength="40" /></label>
      <label className="booking-wide">Notes for the team<textarea name="notes" rows="3" maxLength="1500" placeholder="A show you have in mind, accessibility needs, or keepsake ideas…" /></label>
    </div><div className="booking-includes"><b>Experience details to discuss</b><span>VIP access · photo keepsake · memorabilia · hotel and local transport arrangements</span><small>Specific inclusions, availability, and price are agreed with the team before anything is confirmed.</small></div><label className="booking-acknowledge"><input type="checkbox" required /><span>I understand this sends a request. It does not confirm a booking or charge a payment.</span></label>{message && <p className="checkout-error" role="alert">{message}</p>}<div className="booking-step-actions"><button type="button" className="booking-prev" onClick={() => setStep(2)}><ArrowLeft size={14} /> CHANGE DATE</button><button className="button button-red" type="submit" disabled={sending}>{sending ? 'SENDING REQUEST…' : <>SEND REQUEST <ArrowRight size={15} /></>}</button></div></form> : <div className="booking-confirmation"><span className="confirmation-mark"><Check /></span><span className="step-kicker">REQUEST RECEIVED</span><h3>We have your<br /><em>holiday plans.</em></h3><p>Your request is saved. This is not a confirmed appointment; the team will contact you about availability, arrangements, and price.</p><small>REQUEST REFERENCE {reference.slice(0, 8).toUpperCase()}</small></div>}
  </div>
}
