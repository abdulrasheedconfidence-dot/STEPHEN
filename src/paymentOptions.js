export const paymentOptions = [
  { id: 'bank-transfer', label: 'Bank or wire transfer' },
  { id: 'paypal', label: 'PayPal' },
  { id: 'card', label: 'Card payments' },
  { id: 'crypto', label: 'Crypto' },
]

export const paymentMethodName = (id) => paymentOptions.find((option) => option.id === id)?.label || id

export const paymentSupportEmail = import.meta.env.VITE_PAYMENT_SUPPORT_EMAIL || 'support.stephencolbertonline@gmail.com'
