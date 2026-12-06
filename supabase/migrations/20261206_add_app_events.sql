-- Usage events: when a signed-in user's app comes to the foreground, goes idle or is backgrounded.
-- Used to measure how long people are actively in Clem. Run this in the Supabase SQL editor.
--
-- What is stored: the user id, a random session id per time the app is brought to the front, the
-- event type, a timestamp and the platform (ios or web). No screens, content or device identifiers.
--
-- Rows can only be added by the signed-in user for themselves. Nobody can read or change them through
-- the API; read them in the SQL editor or with the service role. Deleting an account removes its rows
-- (on delete cascade), so no change is needed to the account deletion route.

begin;

create table if not exists public.app_events (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  session_id  uuid not null,
  event       text not null check (event in ('open', 'active', 'idle', 'background', 'signout')),
  occurred_at timestamptz not null,
  platform    text not null default 'web',
  received_at timestamptz not null default now()
);

create index if not exists app_events_user_time on public.app_events (user_id, occurred_at);
create index if not exists app_events_session on public.app_events (session_id, occurred_at);

alter table public.app_events enable row level security;

drop policy if exists "app_events_insert_own" on public.app_events;
create policy "app_events_insert_own" on public.app_events
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

-- Only the signed-in owner may add rows; anonymous callers get nothing.
revoke all on public.app_events from anon;
revoke all on public.app_events from authenticated;
grant insert on public.app_events to authenticated;

-- Active time per session: an open or active event counts until the next event in that session.
-- A single gap is capped at 30 minutes, so a missing event cannot add hours. The last span of a
-- session that ends in a crash (no later event) is not counted.
create or replace view public.app_session_active as
with spans as (
  select
    user_id,
    session_id,
    occurred_at,
    least(
      extract(epoch from (lead(occurred_at) over (partition by session_id order by occurred_at) - occurred_at)),
      1800
    ) as seconds,
    event,
    lead(occurred_at) over (partition by session_id order by occurred_at) as next_at
  from public.app_events
)
select
  user_id,
  session_id,
  min(occurred_at)                       as started_at,
  coalesce(sum(seconds) filter (where event in ('open', 'active') and next_at is not null), 0)::int
                                         as active_seconds
from spans
group by user_id, session_id;

-- Per user per day, for a quick look at engagement.
create or replace view public.app_daily_engagement as
select
  user_id,
  (started_at at time zone 'utc')::date as day,
  count(*)                              as sessions,
  sum(active_seconds)                   as active_seconds
from public.app_session_active
group by user_id, (started_at at time zone 'utc')::date;

-- The views are for the SQL editor only, not the API.
revoke all on public.app_session_active from anon, authenticated;
revoke all on public.app_daily_engagement from anon, authenticated;

commit;
