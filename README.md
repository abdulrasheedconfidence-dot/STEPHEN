# A Colbert Christmas

A responsive holiday storefront with Supabase customer sign-in and Postgres storage, Vercel Functions for the private API, crypto checkout with manual payment review, an admin dashboard, premium fan club membership, and a guided meet-and-greet booking flow.

## Connect the existing Supabase project

1. In Supabase, open **SQL Editor**, paste and run [`supabase/schema.sql`](supabase/schema.sql). It creates the profile, order, booking, inquiry, and webhook event tables with Row Level Security enabled.
2. In Supabase **Authentication → URL Configuration**, set the Site URL to your Vercel deployment URL and add that URL plus `https://your-domain/account` to the allowed redirect URLs. Add your final custom domain after DNS is connected.
3. In the Supabase project settings, copy the Project URL, publishable key, and secret key. The publishable key is used in the browser; the secret key is only used by the server.
4. Add Vercel environment variables for Production and Preview:

   - `VITE_SUPABASE_URL` — Supabase Project URL
   - `VITE_SUPABASE_PUBLISHABLE_KEY` — Supabase publishable key
   - `SUPABASE_URL` — the same Project URL
   - `SUPABASE_SECRET_KEY` — Supabase secret key; keep it server-only
   - `ADMIN_PASSWORD` — unique password with at least 16 characters
   - `ADMIN_SESSION_SECRET` — random string with at least 32 characters
   - `DATA_ENCRYPTION_KEY` — base64-encoded random 32-byte key

   For an existing Supabase database, run `supabase/server_role_permissions.sql` once in Dashboard → SQL Editor. This lets the Vercel server role read and write the private order and booking tables while keeping browser access behind the existing RLS policies.

   Generate the encryption key with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"` and the admin session secret with `node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"`.
5. Redeploy the Vercel project after saving environment variables.

The Vercel Supabase Marketplace integration can provision and sync Supabase environment variables. Check that both public and server-only variables are present after connecting it.

## Local development

Requires Node.js 22.5 or newer.

1. Install packages with `npm install`.
2. Copy `.env.example` to `.env` and fill in the Supabase URL, publishable key, and secret key. Add your local site URL to Supabase's allowed redirect URLs.
3. Run `npm run dev` and open `http://localhost:5173`.

The API runs on port 8787 and Vite proxies `/api/*` to it. If Supabase environment variables are missing, the storefront can still render, but sign-in and data actions will explain that configuration is incomplete.

## Data and access

Customer passwords and sessions are managed by Supabase Auth. API requests include the signed-in customer's Supabase access token; the API validates it before accessing that customer's records. Admin access uses an HTTP-only signed session cookie. Supabase secret keys and the data encryption key must only be set as server environment variables.

Orders, booking details, fan club inquiries, and admin booking notes are encrypted with AES-256-GCM before storage. The API decrypts them only for the signed-in customer or admin dashboard. Row Level Security is enabled on all tables, and customer read policies limit direct table access to that customer's rows.

Meet-and-greet bookings save a pending record, show the selected crypto wallet, and accept a payment screenshot for manual review. A screenshot does not confirm a booking; staff must verify the payment and date. The current packages are $5,000 for standard flight (one day), $15,000 for private jet (three days), and $599 for Zoom. Christmas holiday bookings close after December 25, 2026.

## Crypto payments and email setup

The active storefront checkout uses BTC, ETH, and USDT on Ethereum (ERC-20). It does not call Stripe, so Stripe keys are not required for these checkout and booking flows. Payment screenshots are stored in a private Supabase bucket; run `supabase/payment_proofs.sql` once in the Supabase SQL Editor before accepting uploads. Staff manually review screenshots and mark orders or bookings after verification. The site displays USD amounts; it does not lock a crypto conversion rate.

Physical orders under $200 have a fixed $19 shipping fee. Physical orders of $200 or more ship free. Tax is not calculated in the current crypto checkout and the displayed total is before tax.

Optional request email notifications use Resend. Set `RESEND_API_KEY`, `NOTIFICATION_EMAIL`, and `NOTIFICATION_FROM`. Without those, submitted requests are still saved and visible in the admin area.

## Deploy and custom domain

Vercel builds the Vite storefront and deploys the `api/[...path].js` serverless function. The SPA fallback rewrite must exclude `/api/*`; otherwise checkout and booking POST requests are rewritten to `index.html` and return 405. Import the GitHub repository into Vercel and use the default Vite build settings. Add the custom domain in Vercel Project Settings → Domains, then copy the exact DNS records Vercel displays into Hostinger. Keep the domain registered at Hostinger; do not change nameservers unless Vercel specifically instructs you to.

Connect the custom domain after the deployment succeeds. Email, shipping charges under $200, tax handling, customer support, privacy, returns, and shipping policies still need their live settings before launch.
