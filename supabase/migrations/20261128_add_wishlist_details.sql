-- Keeps a wishlist entry's price and its worked-out closet details (category, colour, season,
-- ratings), so the piece is complete when it moves to the closet. Safe to run more than once.
-- Until it is run, the app keeps these on the device only.
alter table public.wishlist add column if not exists price text;
alter table public.wishlist add column if not exists details jsonb;

notify pgrst, 'reload schema';
