import { useState } from 'react'
import { Check, Copy, UploadCloud } from 'lucide-react'
import { apiFetch } from './supabase.js'
import { cryptoWallets } from './cryptoWallets.js'

const money = (cents) => `$${(cents / 100).toFixed(2)} USD`

export default function CryptoPayment({ type, id, method, amountCents, onComplete }) {
  const [file, setFile] = useState(null)
  const [transactionHash, setTransactionHash] = useState('')
  const [error, setError] = useState('')
  const [uploading, setUploading] = useState(false)
  const [copied, setCopied] = useState(false)
  const wallet = cryptoWallets[method]

  async function copyAddress() {
    await navigator.clipboard.writeText(wallet.address)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1800)
  }

  async function uploadProof(event) {
    event.preventDefault()
    if (!file) { setError('Choose a payment screenshot first.'); return }
    setError(''); setUploading(true)
    try {
      const data = new FormData()
      data.set('recordType', type)
      data.set('recordId', id)
      data.set('paymentMethod', method)
      data.set('transactionHash', transactionHash.trim())
      data.set('file', file)
      const response = await apiFetch('/api/payment-proof', { method: 'POST', body: data })
      const rawResponse = await response.text()
      let result = null
      try { result = rawResponse ? JSON.parse(rawResponse) : null } catch { }
      if (!result || typeof result !== 'object') throw new Error(`The payment proof service returned no usable response (HTTP ${response.status}). Your screenshot was not confirmed as received. Please try again.`)
      if (!response.ok) throw new Error(result.error || 'The screenshot could not be sent.')
      if (!result.received) throw new Error('The payment proof service did not confirm receipt. Please try again before leaving this page.')
      onComplete()
    } catch (issue) { setError(issue.message || 'The screenshot could not be sent.') } finally { setUploading(false) }
  }

  if (!wallet?.address) return <section className="crypto-payment-card"><h2>Wallet details pending</h2><p>This wallet address has not been added yet. Please choose Bitcoin or Ethereum, or return after the USDT address is configured.</p></section>

  return <section className="crypto-payment-card"><span className="step-kicker">PAYMENT DETAILS</span><h2>Pay with {wallet.name}</h2><p className="crypto-payment-network">Network: <b>{wallet.network}</b></p><div className="crypto-amount-due"><span>AMOUNT DUE</span><b>{money(amountCents)}</b><small>Send the crypto equivalent of this USD amount. The site does not lock a coin conversion; the team checks the transfer manually.</small></div><div className="crypto-wallet-detail"><img src={wallet.qr} alt={`${wallet.name} wallet QR code`} /><div><span>Wallet address</span><code>{wallet.address}</code><button type="button" className="crypto-copy-address" onClick={copyAddress}>{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? 'COPIED' : 'COPY ADDRESS'}</button></div></div><form className="payment-proof-form" onSubmit={uploadProof}><label className="payment-proof-upload"><UploadCloud size={19} /><span>{file ? file.name : 'Upload your payment screenshot'}</span><small>PNG, JPG or WebP · up to 4 MB</small><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => setFile(event.target.files?.[0] || null)} required /></label><label className="transaction-hash-field">Transaction ID <span>OPTIONAL</span><input value={transactionHash} onChange={(event) => setTransactionHash(event.target.value)} maxLength="180" placeholder="Paste the transaction hash if available" /></label>{error && <p className="checkout-error" role="alert">{error}</p>}<button type="submit" className="button button-red" disabled={uploading || !file}>{uploading ? 'UPLOADING PROOF…' : 'SUBMIT PAYMENT PROOF'}</button><p>Submitting a screenshot sends it for manual review. It does not automatically confirm payment.</p></form></section>
}
