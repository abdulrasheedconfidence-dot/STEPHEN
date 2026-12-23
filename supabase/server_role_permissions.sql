-- Apply once in Supabase Dashboard > SQL Editor for an existing installation.
-- The Vercel API uses SUPABASE_SECRET_KEY, which must be the project's server-only secret key.
-- This grants access only to service_role; anon and authenticated retain their existing RLS rules.
grant usage on schema public to service_role;
grant all privileges on table
  public.profiles,
  public.orders,
  public.bookings,
  public.inquiries,
  public.webhook_events
to service_role;
