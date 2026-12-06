-- Make sure each user can only read and write their own rows in items, folders, wishlist
-- and profiles, and record that setup in the repo (it previously lived only in the dashboard).
--
-- Live policies already matched user_id to auth.uid() on all four tables, but:
--   * policies do nothing unless row level security is ENABLED on the table, and
--   * several tables had two overlapping policies, applied to the `public` role (which includes anon).
-- This enables RLS (safe to repeat), replaces the duplicates with one owner policy per table for
-- signed-in users only, and removes direct table access from the anon role as a second layer.
-- The server's service role key (account deletion) bypasses RLS and is unaffected.
-- Run this in the Supabase SQL editor.

begin;

alter table public.items    enable row level security;
alter table public.folders  enable row level security;
alter table public.wishlist enable row level security;
alter table public.profiles enable row level security;

-- items
drop policy if exists "Users own their items" on public.items;
drop policy if exists "items_owner" on public.items;
create policy "items_owner" on public.items
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- folders
drop policy if exists "Users own their folders" on public.folders;
drop policy if exists "folders_owner" on public.folders;
create policy "folders_owner" on public.folders
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- wishlist
drop policy if exists "Users own their wishlist" on public.wishlist;
drop policy if exists "wishlist_owner" on public.wishlist;
create policy "wishlist_owner" on public.wishlist
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- profiles
drop policy if exists "Users can read and write their own profile" on public.profiles;
drop policy if exists "profiles_owner" on public.profiles;
create policy "profiles_owner" on public.profiles
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Signed-out visitors have no reason to touch these tables.
revoke all on public.items, public.folders, public.wishlist, public.profiles from anon;

commit;

-- brands is a shared, read-only reference table (policy "Brands are publicly readable",
-- anon + authenticated, SELECT only). No write policy exists, so only the service role can change it.

-- Verify afterwards:
--   select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
--   where n.nspname = 'public' and c.relkind = 'r';          -- every table should show true
--   select tablename, policyname, cmd, roles from pg_policies where schemaname = 'public';
