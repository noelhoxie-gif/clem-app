-- Adds a description of each piece (formality, pattern, warmth, fit) used by outfit recommendations.
-- Safe to run more than once. Until it is run, the app keeps these on the device only.
alter table public.items add column if not exists attributes jsonb;

notify pgrst, 'reload schema';
