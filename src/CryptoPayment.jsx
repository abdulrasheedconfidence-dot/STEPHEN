import { useEffect, useState } from 'react'
import { Check, Copy, RefreshCw, UploadCloud } from 'lucide-react'
import { apiFetch } from './supabase.js'
import { cryptoWallets } from './cryptoWallets.js'

const money = (cents) => `$${(cents / 100).toFixed(2)} USD`

export default function CryptoPayment({ type, id, method, amountCents, onComplete }) {
  const [file, setFile] = useState(null)
  const [transactionHash, setTransactionHash] = useState('')
  const [error, setError] = useState('')
  const [uploading, setUploading] = useState(false)
  const [copied, setCopied] = useState(false)
  const [quote, setQuote] = useState(null)
  const [quoteError, setQuoteError] = useState('')
  const [loadingQuote, setLoadingQuote] = useState(false)
  const wallet = cryptoWallets[method]

  async function refreshQuote(signal) {
    setLoadingQuote(true); setQuoteError('')
    try {
      const response = await apiFetch(`/api/crypto-quote?method=${encodeURIComponent(method)}&amountCents=${amountCents}`, { signal })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'The live rate could not be loaded.')
      setQuote(result)
    } catch (issue) {
      if (issue.name !== 'AbortError') { setQuote(null); setQuoteError(issue.message || 'The live rate could not be loaded.') }
    } finally { if (!signal?.aborted) setLoadingQuote(false) }
  }

  useEffect(() => {
    const controller = new AbortController()
    refreshQuote(controller.signal)
    return () => controller.abort()
  }, [method, amountCents])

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
      if (quote) {
        data.set('quoteRateUsd', String(quote.rateUsd))
        data.set('quotedCryptoAmount', String(quote.cryptoAmount))
        data.set('quoteUpdatedAt', quote.updatedAt)
      }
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

  return <section className="crypto-payment-card"><span className="step-kicker">PAYMENT DETAILS</span><h2>Pay with {wallet.name}</h2><p className="crypto-payment-network">Network: <b>{wallet.network}</b></p><div className="crypto-amount-due"><span>AMOUNT DUE</span><b>{money(amountCents)}</b>{quote ? <strong className="crypto-equivalent">≈ {quote.cryptoAmount.toLocaleString('en-US', { maximumFractionDigits: method === 'bitcoin' ? 8 : method === 'ethereum' ? 6 : 2 })} {quote.currency}</strong> : <small>{loadingQuote ? 'Loading the latest market conversion…' : quoteError || 'Live crypto equivalent is temporarily unavailable.'}</small>}{quote && <small>Indicative live rate · 1 {quote.currency} = ${quote.rateUsd.toLocaleString('en-US', { maximumFractionDigits: method === 'usdt' ? 4 : 2 })} USD · updated {new Date(quote.updatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · {quote.source}</small>}<button type="button" className="crypto-refresh-quote" disabled={loadingQuote} onClick={() => refreshQuote()}><RefreshCw size={13} /> {loadingQuote ? 'UPDATING RATE…' : 'REFRESH LIVE RATE'}</button><small>Crypto prices can change before a transfer confirms. The team verifies the amount received; this quote is not a locked exchange rate.</small></div><div className="crypto-wallet-detail"><img src={wallet.qr} alt={`${wallet.name} wallet QR code`} /><div><span>Wallet address</span><code>{wallet.address}</code><button type="button" className="crypto-copy-address" onClick={copyAddress}>{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? 'COPIED' : 'COPY ADDRESS'}</button></div></div><form className="payment-proof-form" onSubmit={uploadProof}><label className="payment-proof-upload"><UploadCloud size={19} /><span>{file ? file.name : 'Upload your payment screenshot'}</span><small>PNG, JPG or WebP · up to 4 MB</small><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => setFile(event.target.files?.[0] || null)} required /></label><label className="transaction-hash-field">Transaction ID <span>OPTIONAL</span><input value={transactionHash} onChange={(event) => setTransactionHash(event.target.value)} maxLength="180" placeholder="Paste the transaction hash if available" /></label>{error && <p className="checkout-error" role="alert">{error}</p>}<button type="submit" className="button button-red" disabled={uploading || !file}>{uploading ? 'UPLOADING PROOF…' : 'SUBMIT PAYMENT PROOF'}</button><p>Submitting a screenshot sends it for manual review. It does not automatically confirm payment.</p></form></section>
}
