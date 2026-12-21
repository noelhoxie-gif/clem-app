-- Subscriptions table for RevenueCat billing + 7-day no-card free trial.
-- Existing accounts at the time this migration runs are grandfathered free.

create table if not exists public.subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  status text not null default 'free',
  entitlement_id text,
  product_id text,
  store text,
  expires_at timestamptz,
  grandfathered boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.subscriptions enable row level security;

-- Users can read their own subscription row; only the server webhook (service role) writes.
drop policy if exists "Users can read own subscription" on public.subscriptions;
create policy "Users can read own subscription"
  on public.subscriptions
  for select to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.subscriptions from anon;
revoke all on public.subscriptions from authenticated;
grant select on public.subscriptions to authenticated;

-- Grandfather every existing beta account created before billing launched.
insert into public.subscriptions (user_id, status, grandfathered)
select id, 'grandfathered', true
from auth.users
on conflict (user_id) do nothing;
