-- Make sure every column the app saves actually exists.
--
-- The app saves these fields (src/lib/vesti/db.ts), but some were added to the code without
-- their migration ever being run in Supabase. A missing column makes EVERY save of that table
-- fail with "Could not find the '<column>' column ... in the schema cache".
-- This is safe to run more than once: columns that already exist are left alone, and no data
-- is changed. It includes the contents of 20260802_add_item_favorites.sql.
-- Run this in the Supabase SQL editor.

begin;

-- items
alter table public.items add column if not exists status    text    not null default 'active';
alter table public.items add column if not exists favorite  boolean not null default false;
alter table public.items add column if not exists memory    jsonb;
alter table public.items add column if not exists departing jsonb;

-- folders (travel / trip planning fields)
alter table public.folders add column if not exists cover             text;
alter table public.folders add column if not exists item_ids          jsonb not null default '[]'::jsonb;
alter table public.folders add column if not exists destination       text;
alter table public.folders add column if not exists start_date        text;
alter table public.folders add column if not exists end_date          text;
alter table public.folders add column if not exists day_assignments   jsonb;
alter table public.folders add column if not exists night_assignments jsonb;

-- wishlist
alter table public.wishlist add column if not exists image       text;
alter table public.wishlist add column if not exists brand       text;
alter table public.wishlist add column if not exists description text;

commit;

-- Make the API pick up the new columns immediately.
notify pgrst, 'reload schema';

-- Verify afterwards (every column listed above should appear):
--   select table_name, column_name, data_type from information_schema.columns
--   where table_schema = 'public' and table_name in ('items', 'folders', 'wishlist', 'profiles')
--   order by table_name, ordinal_position;
