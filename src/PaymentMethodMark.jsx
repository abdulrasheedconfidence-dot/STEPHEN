import { Building2, CreditCard } from 'lucide-react'

export default function PaymentMethodMark({ method }) {
  if (method === 'bank-transfer') return <span className="payment-method-mark bank-mark" aria-hidden="true"><Building2 size={22} /></span>
  if (method === 'paypal') return <span className="payment-method-mark paypal-mark" aria-hidden="true"><b>P</b><i>P</i></span>
  if (method === 'card') return <span className="payment-method-mark card-mark" aria-hidden="true"><CreditCard size={22} /></span>
  return <span className="payment-method-mark crypto-mark" aria-hidden="true"><i>BTC</i><i>ETH</i><i>USDT</i></span>
}
