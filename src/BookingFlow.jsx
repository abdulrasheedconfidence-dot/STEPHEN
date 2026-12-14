import { useState } from 'react'
import { ArrowLeft, ArrowRight, CalendarDays, Check, MapPin, Plane, Video } from 'lucide-react'
import { apiFetch } from './supabase.js'

const options = [
  { id: 'in-person', title: 'In-person meet & greet', copy: 'A personal visit, with travel arrangements discussed with the team.', icon: MapPin },
  { id: 'zoom-interview', title: 'Zoom interview', copy: 'A private virtual conversation or interview.', icon: Video },
  { id: 'holiday-experience', title: 'Holiday experience', copy: 'A multi-day trip or celebration shaped around your plans.', icon: CalendarDays },
]

export default function BookingFlow({ user, onAccount }) {
  const [step, setStep] = useState(1)
  const [experience, setExperience] = useState('')
  const [message, setMessage] = useState('')
  const [reference, setReference] = useState('')
  const [sending, setSending] = useState(false)

  async function submit(event) {
    event.preventDefault(); setSending(true); setMessage('')
    const form = new FormData(event.currentTarget)
    const details = Object.fromEntries(form.entries())
    details.experience = experience
    if (experience === 'zoom-interview') details.travel = 'not-applicable'
    try {
      const response = await apiFetch('/api/bookings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(details) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'We could not save your request.')
      setReference(result.reference); setStep(3)
    } catch (error) { setMessage(error.message) } finally { setSending(false) }
  }

  return <div className="booking-flow">
    <div className="booking-flow-top"><div><span>YOUR EXPERIENCE</span><b>0{step > 2 ? 2 : step} <i>/ 02</i></b></div><div className="booking-progress"><span style={{ width: `${step === 1 ? 50 : 100}%` }} /></div></div>
    {!user ? <div className="booking-signin"><h3>Start with your account.</h3><p>Sign in or create an account to save the request and track the team’s reply in your dashboard.</p><button className="button button-red" onClick={onAccount}>SIGN IN OR CREATE ACCOUNT <ArrowRight size={15} /></button></div> : step === 1 ? <div className="booking-step"><span className="step-kicker">01 · CHOOSE YOUR EXPERIENCE</span><h3>What kind of moment<br />do you have in mind?</h3><div className="experience-option-grid">{options.map(({ id, title, copy, icon: Icon }) => <button type="button" key={id} className={`experience-option ${experience === id ? 'selected' : ''}`} onClick={() => setExperience(id)} aria-pressed={experience === id}><span className="experience-option-icon"><Icon size={19} /></span><span><b>{title}</b><small>{copy}</small></span>{experience === id && <Check className="experience-option-check" size={17} />}</button>)}</div><button className="button button-red booking-next" disabled={!experience} onClick={() => setStep(2)}>SET THE DETAILS <ArrowRight size={15} /></button></div> : step === 2 ? <form className="booking-step" onSubmit={submit}><span className="step-kicker">02 · PREFERENCES</span><h3>Make it yours.</h3><p className="booking-selected-type">{options.find((option) => option.id === experience)?.title}</p><div className="booking-fields">
      {experience !== 'zoom-interview' && <label>Travel preference<select name="travel" required defaultValue=""><option value="" disabled>Select an option</option><option value="standard-flight">Standard flight</option><option value="private-jet">Private jet</option><option value="not-applicable">I’ll arrange my own travel</option></select></label>}
      <label>{experience === 'zoom-interview' ? 'Your time zone' : 'Preferred location'}<input name="location" required maxLength="180" placeholder={experience === 'zoom-interview' ? 'e.g. America/New_York' : 'City, state or country'} /></label>
      <label>Preferred date<input type="date" name="date" required min={new Date().toISOString().slice(0, 10)} /></label><label>Preferred time<input type="time" name="time" required /></label>
      <label>Number of guests<select name="guests" required defaultValue="1">{Array.from({ length: 10 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1} {i === 0 ? 'person' : 'people'}</option>)}</select></label>
      <label>Duration<select name="days" required defaultValue="1">{[1, 2, 3, 4, 5, 7, 10, 14].map((day) => <option key={day} value={day}>{day} {day === 1 ? 'day' : 'days'}</option>)}</select></label>
      <label className="booking-wide">What would make this special?<textarea name="notes" rows="4" maxLength="1500" placeholder="Interests, accessibility needs, a show you have in mind, or a keepsake idea…" /></label>
    </div><div className="booking-includes"><b>Ideas for your experience</b><span>Photo keepsake · framed photograph · short video clip · memorabilia</span><small>These are preferences to discuss. Specific benefits depend on availability and final arrangements.</small></div>{message && <p className="checkout-error" role="alert">{message}</p>}<div className="booking-step-actions"><button type="button" className="booking-prev" onClick={() => setStep(1)}><ArrowLeft size={14} /> BACK</button><button className="button button-red" type="submit" disabled={sending}>{sending ? 'SAVING REQUEST…' : <>SEND REQUEST <ArrowRight size={15} /></>}</button></div><p className="booking-quote-note">No price is charged or confirmed here. The team will review dates, location, travel, and pricing with you.</p></form> : <div className="booking-confirmation"><span className="confirmation-mark"><Check /></span><span className="step-kicker">REQUEST SAVED</span><h3>Your plans are<br /><em>in the right hands.</em></h3><p>We’ve saved your request to your account. It is not a confirmed booking; the team will contact you about availability, inclusions, and price.</p><small>Reference {reference.slice(0, 8).toUpperCase()}</small></div>}
  </div>
}
