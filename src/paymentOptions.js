export const paymentOptions = [
  { id: 'crypto', label: 'Cryptocurrency', detail: 'Ask the team for supported coins and payment instructions.' },
  { id: 'paypal', label: 'PayPal', detail: 'Ask the team whether PayPal is available for your payment.' },
  { id: 'bank-transfer', label: 'Bank or wire transfer', detail: 'Request the current bank transfer details.' },
  { id: 'card', label: 'Card payment', detail: 'Ask the team about an available card payment option.' },
]

export const paymentMethodName = (id) => paymentOptions.find((option) => option.id === id)?.label || id

export const paymentSupportEmail = import.meta.env.VITE_PAYMENT_SUPPORT_EMAIL || 'support.stephencolbertonline@gmail.com'
