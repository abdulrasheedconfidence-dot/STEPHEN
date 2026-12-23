# A Colbert Christmas

A responsive holiday storefront with Supabase customer sign-in and Postgres storage, Vercel Functions for the private API, an email-based payment request flow, an admin dashboard, premium fan club membership, and a guided meet-and-greet booking flow.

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

Meet-and-greet bookings save a pending record and let the customer request payment details by email. The request includes the selected payment preference and amount; the booking is not confirmed until staff verify payment and date availability. The current packages are $5,000 for standard flight (one day), $15,000 for private jet (three days), and $599 for Zoom. Christmas holiday bookings close after December 25, 2026.

## Payment requests and email setup

Checkout and meet-and-greet booking let customers select cryptocurrency, PayPal, bank/wire transfer, or card as their preferred payment method. The site saves the order or booking, then opens a pre-filled email draft addressed to `support.stephencolbertonline@gmail.com` with the reference, USD amount, and selected method. The customer must send the draft themselves. No payment is processed or confirmed by the website; the team replies with current payment instructions and verifies payment manually. The support address can be changed with the public Vite variable `VITE_PAYMENT_SUPPORT_EMAIL`.

Physical orders under $200 have a fixed $19 shipping fee. Physical orders of $200 or more ship free. Tax is not calculated and the displayed total is before tax.

### Resend notifications and branded Supabase Auth email

1. In Resend, add a sending domain you control and publish the DNS records Resend provides. Wait until the domain shows verified.
2. Create a Resend API key. Set these Vercel Production variables (and Preview if needed):
   - `RESEND_API_KEY` — the Resend API key, server-only.
   - `NOTIFICATION_EMAIL` — the inbox that should receive new requests and payment-proof alerts.
   - `NOTIFICATION_FROM` — a verified sender, for example `A Colbert Christmas <orders@your-verified-domain>`.
   - `PUBLIC_BASE_URL` — the deployed website origin, such as `https://your-domain`.
3. In Supabase, open **Authentication → SMTP Settings**, enable custom SMTP, and use Resend’s SMTP settings: host `smtp.resend.com`, port `465`, username `resend`, password your Resend API key, sender email on the verified domain, and sender name `A Colbert Christmas`.
4. In **Authentication → Email Templates → Confirm signup**, set the subject to `Verify your A Colbert Christmas account` and paste `supabase/templates/confirm-signup.html` into the message body. The template uses Supabase’s `{{ .ConfirmationURL }}` variable. Keep email confirmation enabled and allow the production home URL in Authentication → URL Configuration.
5. Redeploy Vercel after adding its environment variables. Supabase Auth sends signup verification via its SMTP configuration; the Vercel app uses Resend to alert the admin when a payment screenshot arrives and email customers when proof is received or an order/booking is approved.

Use a sender name for the website, such as **A Colbert Christmas**, with a domain you control and have verified. Do not make the sender appear to be a personal email from Stephen Colbert unless that mailbox and identity are actually authorized and controlled. Without Resend variables, database updates still save, but email notifications report as unsent.

## Deploy and custom domain

Vercel builds the Vite storefront and deploys the shared `api/index.js` serverless function, which routes requests to the API handler. The API rewrite must be listed before the SPA fallback. Import the GitHub repository into Vercel and use the default Vite build settings. Add the custom domain in Vercel Project Settings → Domains, then copy the exact DNS records Vercel displays into Hostinger. Keep the domain registered at Hostinger; do not change nameservers unless Vercel specifically instructs you to.

Connect the custom domain after the deployment succeeds. Email, shipping charges under $200, tax handling, customer support, privacy, returns, and shipping policies still need their live settings before launch.
