-- Run this once in Supabase Dashboard > SQL Editor.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, email)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.email, '')
  )
  on conflict (id) do update
    set full_name = excluded.full_name,
        email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert or update of email, raw_user_meta_data on auth.users
  for each row execute procedure public.handle_new_user();

insert into public.profiles (id, full_name, email)
select id, coalesce(raw_user_meta_data ->> 'full_name', ''), coalesce(email, '')
from auth.users
on conflict (id) do update
  set full_name = excluded.full_name,
      email = excluded.email;

create table if not exists public.orders (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  status text not null default 'awaiting_payment',
  currency text not null default 'USD',
  total_cents integer not null,
  items jsonb not null default '[]'::jsonb,
  customer_encrypted text not null,
  stripe_session_id text unique
);

create table if not exists public.bookings (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  status text not null default 'request_received',
  details_encrypted text not null,
  admin_note_encrypted text
);

create table if not exists public.inquiries (
  id uuid primary key,
  user_id uuid references auth.users(id) on delete set null,
  kind text not null check (kind in ('meet-and-greet', 'fan-club')),
  created_at timestamptz not null default now(),
  status text not null default 'new',
  details_encrypted text not null
);

create table if not exists public.webhook_events (
  id text primary key,
  received_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.orders enable row level security;
alter table public.bookings enable row level security;
alter table public.inquiries enable row level security;
alter table public.webhook_events enable row level security;

drop policy if exists "Customers can read their profile" on public.profiles;
create policy "Customers can read their profile" on public.profiles
  for select to authenticated using (id = (select auth.uid()));

drop policy if exists "Customers can read their orders" on public.orders;
create policy "Customers can read their orders" on public.orders
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "Customers can read their bookings" on public.bookings;
create policy "Customers can read their bookings" on public.bookings
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "Customers can read their inquiries" on public.inquiries;
create policy "Customers can read their inquiries" on public.inquiries
  for select to authenticated using (user_id = (select auth.uid()));

grant select on public.profiles, public.orders, public.bookings, public.inquiries to authenticated;
-- The server API uses SUPABASE_SECRET_KEY (service_role) for protected writes and reads.
grant all privileges on table public.profiles, public.orders, public.bookings, public.inquiries, public.webhook_events to service_role;
revoke all on public.webhook_events from anon, authenticated;
