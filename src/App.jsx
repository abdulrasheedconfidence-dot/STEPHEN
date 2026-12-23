import { useCallback, useEffect, useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, Check, Gift, Heart, MapPin, Menu, Minus, Plane, Plus, ShieldCheck, ShoppingBag, Sparkles, Ticket, X } from 'lucide-react'
import CheckoutPage from './CheckoutPage.jsx'
import AdminPage, { OrderSuccessPage } from './AdminPage.jsx'
import CustomerPage from './CustomerPage.jsx'
import BookingFlow from './BookingFlow.jsx'
import { customerFromAuthUser, supabase } from './supabase.js'

const products = [
  { id: 'shirt', name: 'Damn Good Holidays Tee', category: 'Wearables', price: 50, image: '/images/damn-good-holidays-shirt.webp', alt: 'Green holiday T-shirt with a red and cream winter design' },
  { id: 'sweater', name: 'Krusty Krab Holiday Crewneck', category: 'Wearables', price: 50, image: '/images/krusty-krab-sweater.webp', alt: 'Red Christmas crewneck with a festive Krusty Krab design' },
  { id: 'cathedral-mug', name: 'Cathedral Window Mug', category: 'Drinkware', price: 25, image: '/images/cathedral-mug.webp', alt: 'Black mug with colorful cathedral window artwork' },
  { id: 'late-show-mug', name: 'The Late Show Mug', category: 'Drinkware', price: 25, image: '/images/late-show-mug.webp', alt: 'Navy The Late Show with Stephen Colbert ceramic mug' },
]
const sizes = ['S', 'M', 'L', 'XL', 'XXL']
const dollars = (value) => `$${value.toFixed(2)}`
const routeFromPath = () => {
  const path = window.location.pathname
  if (path.startsWith('/meet-and-greet')) return 'meet'
  if (path.startsWith('/checkout')) return 'checkout'
  if (path.startsWith('/order-success')) return 'order-success'
  if (path.startsWith('/admin')) return 'admin'
  if (path.startsWith('/account')) return 'account'
  return 'home'
}

function App() {
  const [page, setPage] = useState(routeFromPath)
  const [cart, setCart] = useState(() => { try { return JSON.parse(window.localStorage.getItem('colbert-holiday-cart') || '[]') } catch { return [] } })
  const [cartOpen, setCartOpen] = useState(false)
  const [selectedSize, setSelectedSize] = useState({ shirt: 'M', sweater: 'M' })
  const [popupOpen, setPopupOpen] = useState(false)
  const [popupDismissed, setPopupDismissed] = useState(false)
  const [mobileMenu, setMobileMenu] = useState(false)
  const [checkoutStatus, setCheckoutStatus] = useState('')
  const [favorites, setFavorites] = useState([])
  const [customer, setCustomer] = useState(null)
  const [welcomeName, setWelcomeName] = useState('')
  const clearCart = useCallback(() => setCart([]), [])

  useEffect(() => {
    try { window.localStorage.setItem('colbert-holiday-cart', JSON.stringify(cart)) } catch { }
  }, [cart])

  const itemCount = cart.reduce((sum, item) => sum + item.qty, 0)
  const subtotal = cart.reduce((sum, item) => sum + item.price * item.qty, 0)
  const physicalSubtotal = cart.filter((item) => item.id !== 'premium-membership').reduce((sum, item) => sum + item.price * item.qty, 0)

  useEffect(() => {
    const onPop = () => setPage(routeFromPath())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  useEffect(() => {
    if (!supabase) return undefined
    let active = true
    supabase.auth.getSession().then(({ data: { session } }) => { if (active) setCustomer(customerFromAuthUser(session?.user)) })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      const signedInCustomer = customerFromAuthUser(session?.user)
      setCustomer(signedInCustomer)
      const welcomeSeenKey = signedInCustomer ? `colbert-first-login-welcome-${signedInCustomer.id}` : ''
      let hasSeenWelcome = true
      if (welcomeSeenKey) {
        try { hasSeenWelcome = window.localStorage.getItem(welcomeSeenKey) === 'yes' } catch { }
      }
      if (event === 'SIGNED_IN' && signedInCustomer && !hasSeenWelcome) {
        setWelcomeName(signedInCustomer.name)
        setPopupOpen(false)
        setPopupDismissed(true)
      }
    })
    return () => { active = false; subscription.unsubscribe() }
  }, [])

  useEffect(() => {
    if (page !== 'home' || popupDismissed || welcomeName) return undefined
    const timer = window.setTimeout(() => setPopupOpen(true), 5000)
    return () => window.clearTimeout(timer)
  }, [page, popupDismissed])

  const navigate = (next) => {
    const paths = { home: '/', meet: '/meet-and-greet', checkout: '/checkout', admin: '/admin', account: '/account', 'order-success': '/order-success' }
    const path = paths[next] || '/'
    if (window.location.pathname !== path) window.history.pushState({}, '', path)
    setPage(next)
    setPopupOpen(false)
    if (next === 'meet') setPopupDismissed(true)
    setMobileMenu(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const scrollTo = (id) => {
    if (page !== 'home') navigate('home')
    window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }), page === 'home' ? 0 : 50)
    setMobileMenu(false)
  }

  const addToBag = (product) => {
    const size = product.category === 'Wearables' ? selectedSize[product.id] : ''
    const key = `${product.id}-${size}`
    setCart((current) => current.some((item) => item.key === key)
      ? current.map((item) => item.key === key ? { ...item, qty: item.qty + 1 } : item)
      : [...current, { ...product, key, size, qty: 1 }])
    setCartOpen(true)
  }

  const changeQty = (key, change) => setCart((current) => current.map((item) => item.key === key ? { ...item, qty: item.qty + change } : item).filter((item) => item.qty > 0))
  const toggleFavorite = (id) => setFavorites((current) => current.includes(id) ? current.filter((x) => x !== id) : [...current, id])

  const ProductCard = ({ product }) => <article className="real-product-card">
    <div className="real-product-photo"><img src={product.image} alt={product.alt} loading="lazy" /><span className="photo-corner">{product.category === 'Wearables' ? 'THE HOLIDAY EDIT' : 'COLBERT NATION'}</span><button className={`real-favorite ${favorites.includes(product.id) ? 'liked' : ''}`} onClick={() => toggleFavorite(product.id)} aria-label={favorites.includes(product.id) ? `Remove ${product.name} from favorites` : `Save ${product.name}`}><Heart size={17} fill={favorites.includes(product.id) ? 'currentColor' : 'none'} /></button></div>
    <div className="real-product-meta"><span>{product.category}</span><b>{dollars(product.price)}</b></div>
    <h3>{product.name}</h3>
    {product.category === 'Wearables' && <div className="size-picker"><span>SIZE</span>{sizes.map((size) => <button key={size} className={selectedSize[product.id] === size ? 'chosen' : ''} onClick={() => setSelectedSize((current) => ({ ...current, [product.id]: size }))} aria-pressed={selectedSize[product.id] === size}>{size}</button>)}</div>}
    <button className="add-bag-button" onClick={() => addToBag(product)}>ADD TO BAG <Plus size={15} /></button>
  </article>

  return <>
    <div className="holiday-ribbon"><Sparkles size={14} /> THE COLBERT CHRISTMAS SHOP <span>·</span> HOLIDAY ORDERS NOW OPEN</div>
    <header className="site-header new-header">
      <button className="icon-button mobile-toggle" onClick={() => setMobileMenu(!mobileMenu)} aria-label="Toggle navigation">{mobileMenu ? <X /> : <Menu />}</button>
      <button className="brand new-brand" onClick={() => navigate('home')} aria-label="Colbert Christmas shop home"><span className="brand-mark">C<span><Sparkles size={9} aria-hidden="true" /></span></span><span className="brand-name">COLBERT<br />CHRISTMAS</span></button>
      <nav className={`nav new-nav ${mobileMenu ? 'open' : ''}`} aria-label="Main navigation"><button onClick={() => scrollTo('shop')}>THE SHOP</button><button onClick={() => navigate('meet')}>MEET & GREET</button><button onClick={() => scrollTo('membership')}>FAN CLUB</button><button onClick={() => navigate('account')}>{customer ? 'MY ACCOUNT' : 'SIGN IN'}</button></nav>
      <button className="bag-button new-bag" onClick={() => setCartOpen(true)} aria-label={`Shopping bag, ${itemCount} items`}><ShoppingBag size={18} /><span>YOUR BAG</span><b>{itemCount}</b></button>
    </header>

    {page === 'home' ? <main id="top" className="home-page">
      <section className="photo-hero">
        <img className="photo-hero-image" src="/images/colbert-christmas-hero.png" alt="Stephen Colbert in Christmas attire beside a decorated fireplace and tree" />
        <div className="photo-hero-shade" />
        <div className="photo-hero-copy"><span className="handwritten-kicker">A little holiday mischief</span><h1>Give a little<br /><em>Colbert</em> cheer.</h1><p>Thoughtful gifts, festive finds, and a holiday hello worth remembering.</p><div className="photo-hero-actions"><button className="button button-gold" onClick={() => scrollTo('shop')}>SHOP THE COLLECTION <ArrowDown size={15} /></button><button className="hero-meet-link" onClick={() => navigate('meet')}>PLAN A MEET & GREET <ArrowRight size={15} /></button></div></div>
        <div className="hero-side-note"><span>DECEMBER</span><b>THE<br />HOLIDAY<br />EDITION</b><span><Sparkles size={10} aria-hidden="true" /> &nbsp; 2026</span></div>
        <div className="hero-caption"><span>THE MOST WONDERFUL SHOW OF THE YEAR</span><span>SCROLL FOR THE HOLIDAY SHOP ↓</span></div>
      </section>

      <section className="warm-intro"><div className="intro-spark"><Sparkles size={19} aria-hidden="true" /></div><p><span>FOR COLBERT NATION, WITH LOVE.</span><br />A little laughter, a lot of holiday spirit, and gifts made for the people who make every night brighter.</p><div className="intro-flourish">❄ &nbsp; ❄ &nbsp; ❄</div></section>

      <section className="shop-section new-shop section-wrap" id="shop">
        <div className="shop-heading-new"><div><span className="handwritten-kicker">From our holiday shelves</span><h2>Good things.<br /><em>Great stockings.</em></h2></div><div className="shop-heading-note">A FEW FAN FAVORITES<br /><span>Ready for your holiday list.</span></div></div>
        <div className="catalog-group"><div className="catalog-title"><span>01</span><h3>Wearables</h3><i /></div><div className="real-product-grid">{products.filter((product) => product.category === 'Wearables').map((product) => <ProductCard key={product.id} product={product} />)}</div></div>
        <div className="catalog-group drinkware-group"><div className="catalog-title"><span>02</span><h3>Drinkware</h3><i /></div><div className="real-product-grid">{products.filter((product) => product.category === 'Drinkware').map((product) => <ProductCard key={product.id} product={product} />)}</div></div>
      </section>

      <section className="photo-story"><div className="photo-story-copy"><span className="handwritten-kicker">A little more merriment</span><h2>Come for the<br /><em>holiday cheer.</em></h2><p>Stay for the stories, the surprises, and the people who make every show feel like a celebration.</p><button className="story-link" onClick={() => navigate('meet')}>MAKE A HOLIDAY MEMORY <ArrowRight size={15} /></button><div className="photo-story-mark">C<span><Sparkles size={10} aria-hidden="true" /></span></div></div><div className="photo-story-pictures"><img className="story-winter" src="/images/colbert-winter-red.jpg" alt="Stephen Colbert dressed for winter in a bright red coat and scarf" /><figure><img src="/images/meet-and-greet-community.jpg" alt="Stephen Colbert and a guest greeting an enthusiastic group" /><figcaption>A GOOD NIGHT OUT, TOGETHER</figcaption></figure></div></section>

      <section className="fan-club-section" id="membership"><div className="fan-club-image-wrap"><img src="/images/fans-club.png" alt="Fans Club graphic" /></div><div className="fan-club-copy"><span className="handwritten-kicker">For the true believers</span><h2>Join the<br /><em>Fan Club.</em></h2><p>For the fans who show up, know the jokes, and make the whole thing feel like a nation.</p><div className="fan-price"><span>PREMIUM MEMBERSHIP</span><b>$899</b></div><button className="button button-red" onClick={() => addToBag({ id: 'premium-membership', name: 'Premium Fan Club Membership', category: 'Membership', price: 899, image: '/images/fans-club.png', alt: 'Colbert Nation premium fan club membership' })}>ADD MEMBERSHIP TO BAG <Plus size={15} /></button><small>The premium membership is added to your bag for secure checkout.</small></div><div className="fan-club-star"><Sparkles size={30} aria-hidden="true" /></div></section>

      <section className="off-duty-gallery"><div className="gallery-heading"><span className="handwritten-kicker">A few more moments</span><h2>Between the <em>laughs.</em></h2></div><div className="gallery-grid"><figure><img src="/images/colbert-pool-portrait.jpg" alt="Stephen Colbert relaxing by the water" /><figcaption>OFF THE CLOCK</figcaption></figure><figure><img src="/images/colbert-pool-detail.jpg" alt="A candid off-duty portrait of Stephen Colbert" /><figcaption>A LITTLE SUNSHINE</figcaption></figure></div></section>
      <section className="closing-banner"><span><Sparkles size={13} aria-hidden="true" /> &nbsp; A VERY COLBERT CHRISTMAS &nbsp; <Sparkles size={13} aria-hidden="true" /></span><button onClick={() => scrollTo('shop')}>FIND YOUR HOLIDAY FAVORITE <ArrowRight size={15} /></button></section>
    </main> : page === 'meet' ? <main className="meet-page">
      <section className="meet-page-hero"><img src="/images/colbert-winter-red.jpg" alt="Stephen Colbert in a red winter coat and scarf" /><div className="meet-page-shade" /><button className="back-home" onClick={() => navigate('home')}><ArrowLeft size={15} /> BACK TO THE HOLIDAY SHOP</button><div className="meet-page-title"><span className="handwritten-kicker">The gift they’ll talk about</span><h1>Make this<br />Christmas <em>unforgettable.</em></h1><p>Request a personal meet-and-greet experience with Stephen Colbert.</p></div><div className="meet-page-label">A PRIVATE<br />HOLIDAY<br />MOMENT <span><Sparkles size={12} aria-hidden="true" /></span></div></section>
      <section className="experience-intro"><div><span className="handwritten-kicker">More than a hello</span><h2>A night behind<br />the <em>spotlight.</em></h2></div><p>Tell us what you have in mind. Our team will follow up to discuss the show, dates, and details for your Christmas experience.</p></section>
      <section className="experience-content"><div className="experience-image"><img src="/images/meet-and-greet-community.jpg" alt="A group enjoying a special moment at a show" /><div className="image-note">THE BEST NIGHTS<br />ARE SHARED.</div></div><div className="experience-details"><span className="section-overline">YOUR EXPERIENCE MAY INCLUDE</span><h2>All the little<br /><em>extras.</em></h2><ul><li><span><Ticket /></span><div><b>Choose a show</b><small>Tell us which performance you’d love to attend.</small></div></li><li><span><Sparkles /></span><div><b>VIP and backstage access</b><small>A closer look at the magic behind the show.</small></div></li><li><span><Heart /></span><div><b>A photo opportunity</b><small>Take home a keepsake from your visit.</small></div></li><li><span><Gift /></span><div><b>Hotel and local transportation</b><small>Accommodation and in-city transportation included in the arranged experience.</small></div></li></ul><div className="experience-footnote"><ShieldCheck size={15} /> Date, show, and arrangements are coordinated after your inquiry.</div></div></section>
      <section className="booking-section" id="booking"><div className="booking-heading"><span className="handwritten-kicker">A thoughtful first step</span><h2>Design your<br /><em>own experience.</em></h2><p>Choose a format, set your preferences, and send a private request. The team will follow up with a quote and availability.</p><div className="booking-trust-points"><span><ShieldCheck size={15} /> Private request</span><span><Plane size={15} /> Travel preferences</span></div></div><BookingFlow user={customer} onAccount={() => navigate('account')} /></section>
      <section className="meet-photo-strip"><img src="/images/colbert-pool-portrait.jpg" alt="A relaxed portrait of Stephen Colbert" /><div><span className="handwritten-kicker">A story worth keeping</span><p>Make the holiday season a little more memorable.</p></div><img src="/images/colbert-pool-detail.jpg" alt="A candid portrait of Stephen Colbert by the water" /></section>
    </main> : page === 'checkout' ? <CheckoutPage cart={cart} user={customer} onAccount={() => navigate('account')} onBack={() => navigate('home')} onOrderCreated={clearCart} /> : page === 'account' ? <CustomerPage onHome={() => navigate('home')} onUser={setCustomer} /> : page === 'admin' ? <AdminPage onHome={() => navigate('home')} /> : <OrderSuccessPage onHome={() => navigate('home')} onPaid={clearCart} />}

    <footer className="new-footer"><button className="brand new-brand" onClick={() => navigate('home')}><span className="brand-mark">C<span><Sparkles size={9} aria-hidden="true" /></span></span><span className="brand-name">COLBERT<br />CHRISTMAS</span></button><span>MADE FOR COLBERT NATION &nbsp; · &nbsp; THE HOLIDAY EDITION</span><div className="footer-action-links"><button onClick={() => navigate('meet')}>MEET & GREET <ArrowRight size={13} /></button><button onClick={() => navigate('admin')}>ADMIN <ShieldCheck size={13} /></button></div></footer>

    {page === 'home' && welcomeName && <div className="overlay first-login-overlay"><section className="first-login-card" role="dialog" aria-modal="true" aria-labelledby="first-login-title"><span className="welcome-snow"><Sparkles size={32} aria-hidden="true" /></span><span className="handwritten-kicker">Your Colbert Nation account</span><h2 id="first-login-title">Welcome,<br /><em>{welcomeName}.</em></h2><p>Your account is ready. Enjoy the holiday shop.</p><button className="button button-red" onClick={() => { try { window.localStorage.setItem(`colbert-first-login-welcome-${customer?.id}`, 'yes') } catch { } setWelcomeName('') }}>CONTINUE <ArrowRight size={15} /></button></section></div>}
    {page === 'home' && popupOpen && !welcomeName && <div className="overlay welcome-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) { setPopupOpen(false); setPopupDismissed(true) } }}><section className="welcome-card" role="dialog" aria-modal="true" aria-labelledby="welcome-title"><button className="close-button welcome-close" onClick={() => { setPopupOpen(false); setPopupDismissed(true) }} aria-label="Close welcome message"><X /></button><div className="welcome-snow"><Sparkles size={32} aria-hidden="true" /></div><div className="welcome-copy"><span className="handwritten-kicker">A little invitation</span><h2 id="welcome-title">Want to meet<br /><em>Stephen Colbert</em><br />this Christmas?</h2><p>Make room for a holiday memory you’ll be telling for years.</p><button className="button button-red" onClick={() => navigate('meet')}>EXPLORE THE MEET & GREET <ArrowRight size={15} /></button><button className="welcome-dismiss" onClick={() => { setPopupOpen(false); setPopupDismissed(true) }}>I’LL KEEP BROWSING</button></div><div className="welcome-photo"><img src="/images/colbert-winter-red.jpg" alt="Stephen Colbert in a red winter outfit" /></div></section></div>}

    {cartOpen && <div className="overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) setCartOpen(false) }}><aside className="cart-drawer" role="dialog" aria-modal="true" aria-labelledby="cart-title"><div className="drawer-head"><div><span className="eyebrow"><span /> WRAPPED WITH CARE <span /></span><h2 id="cart-title">Your bag <em>({itemCount})</em></h2></div><button className="close-button" onClick={() => setCartOpen(false)} aria-label="Close bag"><X /></button></div>{cart.length ? <><div className="cart-list">{cart.map((item) => <div className="cart-item" key={item.key}><div className="cart-thumb"><img src={item.image} alt="" /></div><div className="cart-item-copy"><h3>{item.name}</h3>{item.size && <span>Size {item.size}</span>}<span>{dollars(item.price)}</span><div className="qty-control"><button onClick={() => changeQty(item.key, -1)} aria-label={`Remove one ${item.name}`}><Minus size={13} /></button><span>{item.qty}</span><button onClick={() => changeQty(item.key, 1)} aria-label={`Add one ${item.name}`}><Plus size={13} /></button></div></div><b className="line-price">{dollars(item.price * item.qty)}</b></div>)}</div><div className="cart-bottom"><p className={`shipping-threshold ${physicalSubtotal >= 200 ? 'unlocked' : ''}`}>{physicalSubtotal === 0 ? 'Your fan membership is digital and needs no shipping.' : physicalSubtotal >= 200 ? 'Free shipping unlocked!' : '$19.00 shipping applies to physical orders under $200.'}</p><div className="subtotal"><span>SUBTOTAL</span><b>{dollars(subtotal)}</b></div><p>Taxes are calculated at secure checkout.</p><button className="button button-red checkout-button" onClick={() => { setCheckoutStatus(''); setCartOpen(false); navigate('checkout') }}>CONTINUE TO CHECKOUT <ArrowRight size={15} /></button>{checkoutStatus && <p className="form-status cart-status" role="status">{checkoutStatus}</p>}</div></> : <div className="empty-cart"><div><ShoppingBag /></div><h3>Your bag is ready for something merry.</h3><button className="button button-red" onClick={() => { setCartOpen(false); scrollTo('shop') }}>BROWSE THE SHOP <ArrowRight size={14} /></button></div>}</aside></div>}

  </>
}

export default App
