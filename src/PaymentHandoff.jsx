import { ArrowRight, Mail, ShieldCheck } from 'lucide-react'
import { paymentMethodName, paymentSupportEmail } from './paymentOptions.js'

const dollars = (value) => `$${(value / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export default function PaymentHandoff({ kind, reference, method, amountCents, customerName, customerEmail, onEmailOpen }) {
  const label = kind === 'booking' ? 'booking' : 'order'
  const subject = `Payment instructions request — ${label} ${reference?.slice(0, 8).toUpperCase() || ''}`
  const body = [
    'Hello,',
    '',
    `I would like to complete my ${label} payment.`,
    `Amount: ${dollars(amountCents)} USD`,
    `Preferred payment method: ${paymentMethodName(method)}`,
    `Reference: ${reference || 'Pending'}`,
    `Name: ${customerName || ''}`,
    `Account email: ${customerEmail || ''}`,
    '',
    'Please reply with the available payment instructions for my selected method. I understand that the order or booking is not confirmed until the team verifies payment and, for bookings, availability.',
    '',
    'Thank you.',
  ].join('\n')
  const mailto = paymentSupportEmail
    ? `mailto:${paymentSupportEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
    : ''

  return <section className="payment-handoff-card" aria-labelledby="payment-handoff-title">
    <span className="confirmation-mark"><Mail /></span>
    <span className="handwritten-kicker">One more step</span>
    <h2 id="payment-handoff-title">Request your<br /><em>payment details.</em></h2>
    <p>Your {label} is saved. Choose “Email the team” to open a pre-filled message with your total and preferred payment method. The team will reply with the next steps.</p>
    <div className="payment-handoff-summary"><span>{label.toUpperCase()} TOTAL</span><b>{dollars(amountCents)} USD</b><small>Preferred method: {paymentMethodName(method)}</small><small>Reference: {reference?.slice(0, 8).toUpperCase()}</small></div>
    {mailto ? <a className="button button-red payment-handoff-button" href={mailto} onClick={onEmailOpen}>EMAIL THE TEAM <ArrowRight size={16} /></a> : <p className="payment-email-missing" role="status">Payment support email is not configured yet. Add <code>VITE_PAYMENT_SUPPORT_EMAIL</code> in Vercel and redeploy to enable the email button.</p>}
    <p className="payment-reply-reminder">After you send your email, if you haven’t received a reply within 2–3 hours, check your Inbox and Spam folders.</p>
    <p className="payment-handoff-note"><ShieldCheck size={16} /> This opens your email app; it does not send the email automatically or confirm payment.</p>
  </section>
}
