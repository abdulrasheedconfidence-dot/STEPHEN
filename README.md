# A Colbert Christmas

A responsive Christmas storefront with customer accounts, merchandise checkout, a private admin dashboard, premium fan club inquiries, and a guided meet-and-greet request flow.

## Local setup

Requires Node.js 22.5 or newer.

1. Install packages: `npm install`
2. Copy `.env.example` to `.env`.
3. Set `ADMIN_PASSWORD`, `SESSION_SECRET`, and `DATA_ENCRYPTION_KEY` in `.env`.
4. Add the payment provider keys and the public site URL.
5. Run `npm run dev`.

Generate the encryption key with:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Generate a session secret with:

```sh
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

The storefront runs on port 5173 and its API on port 8787. Customer sign-in and signup are at `/account`; the admin sign-in is at `/admin`.

## Hosting requirements

Use a Node host that supports a long-running API process and persistent storage. This app uses SQLite for orders and inquiries; point `DATA_FILE` at a persistent disk or the database will be lost when an ephemeral host restarts. Build the storefront with `npm run build`, run the API with `npm run api`, serve the `dist` files, and reverse-proxy `/api/*` to the API process on the same origin. Set `API_HOST=0.0.0.0`, `PUBLIC_BASE_URL=https://your-domain`, `NODE_ENV=production`, and all secrets in the host’s private environment settings. Use HTTPS and back up the database and encryption key securely.

## Checkout and admin

Checkout gathers contact and shipping details, starts a hosted Stripe Checkout session, and never handles or stores card numbers. Paid order status is confirmed from Stripe’s signed webhook or the post-payment verification endpoint. Configure the Stripe webhook for `/api/webhooks/stripe` with `checkout.session.completed` and `checkout.session.expired` events.

Orders are linked to signed-in customer accounts. Passwords are stored as scrypt hashes and customer sessions use random, hashed tokens in HTTP-only cookies. Customer account dashboards show orders, meet-and-greet requests, and premium fan club request status. Booking preferences and fan club inquiries are encrypted with AES-256-GCM using `DATA_ENCRYPTION_KEY`. Admin access requires the configured password and an HTTP-only, SameSite session cookie. The admin dashboard can update order, booking, and fan card statuses, and can add a private note to a booking request.

The meet-and-greet form collects the experience type, preferred date and time, location or time zone, travel preference, guest count, duration, and notes. Submitting it creates a request for review. It does not reserve a date, confirm travel or benefits, quote a price, or charge a customer. Admin notes and the `quoted` status can be used to record follow-up details; connecting quote acceptance and payment remains a later step.

## Still to configure

Orders of $200 or more receive free shipping. Add Stripe secret and webhook keys, the deployment URL, standard shipping-rate IDs for each enabled country (for orders below $200), and Stripe Tax configuration before taking live orders. Optional Resend settings (`NOTIFICATION_EMAIL`, `NOTIFICATION_FROM`, and `RESEND_API_KEY`) send booking and fan club inquiries to the admin inbox; until configured, requests are still encrypted and visible in the admin area. The $899 membership is shown without a billing period until that is confirmed. Before public launch, add email verification and password reset, configure customer support/contact and privacy, returns, and shipping policies, and decide how membership enrollment will be paid and issued. The app currently lets the admin manually mark a fan card active; it does not issue a digital card or process membership payment.
