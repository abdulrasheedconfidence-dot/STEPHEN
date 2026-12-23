export const cryptoWallets = {
  bitcoin: {
    id: 'bitcoin', symbol: '₿', name: 'Bitcoin', network: 'Bitcoin network',
    address: 'bc1q6gr4d3f9m8844l0d8hefjtp3snlktf3lu540kj', qr: '/images/wallet-btc-qr.png',
  },
  ethereum: {
    id: 'ethereum', symbol: 'Ξ', name: 'Ethereum', network: 'Ethereum network',
    address: '0x5b06c42C7969b1bdc2339a653280f546eAA1656D', qr: '/images/wallet-eth-qr.png',
  },
  usdt: {
    id: 'usdt', symbol: '₮', name: 'USDT', network: 'Ethereum network · ERC-20',
    address: '0x5b06c42C7969b1bdc2339a653280f546eAA1656D', qr: '/images/wallet-usdt-eth-qr.png',
  },
}

export const cryptoMethodList = Object.values(cryptoWallets)
