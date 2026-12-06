-- Lock down the closet-images storage bucket.
--
-- Before: a policy ("ANON-Insert q963ft_0") let anyone, signed in or not, upload anywhere in
-- the bucket. Reads were also open to everyone, which allowed listing every user's files.
--
-- After:
--   * Only signed-in users can write, and only inside their own folder: <user id>/...
--   * Files stay publicly readable BY LINK (item photos are saved as public URLs and shared
--     closets rely on them). That works through the bucket's `public` flag, not through a
--     SELECT policy, so nobody can list the bucket; a signed-in user can list only their own folder.
--   * Uploads are capped at 5 MB and limited to JPEG, PNG and WebP.
--
-- The app no longer uses x-upsert, so no UPDATE policy is needed (files are never overwritten).
-- Account deletion and other server work use the service role key, which bypasses these rules.
-- Run this in the Supabase SQL editor.

begin;

-- 1. Remove the open policies and the old per-user ones (recreated below, authenticated only).
drop policy if exists "ANON-Insert q963ft_0" on storage.objects;
drop policy if exists "ANON-READ q963ft_0" on storage.objects;
drop policy if exists "public_read" on storage.objects;
drop policy if exists "user_insert" on storage.objects;
drop policy if exists "user_delete" on storage.objects;
drop policy if exists "user_select" on storage.objects;

-- 2. Bucket settings: public by link, size and type limits.
update storage.buckets
set public = true,
    file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
where id = 'closet-images';

-- 3. Signed-in users manage only their own folder.
create policy "user_insert" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'closet-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "user_select" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'closet-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "user_delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'closet-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

commit;

-- Afterwards, review leftovers written under the old rules (files outside a user folder, such
-- as anon/ or the old top-level studio-temp/). Delete them from Storage in the dashboard or
-- with the Storage API; deleting rows from storage.objects in SQL leaves the files behind.
--
--   select name, created_at from storage.objects
--   where bucket_id = 'closet-images'
--     and name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
--   order by created_at desc;
--
-- Verify (replace <ref> and <anon key>): an upload with only the anon key must now fail.
--
--   curl -i -X POST "https://<ref>.supabase.co/storage/v1/object/closet-images/test/x.jpg" \
--     -H "apikey: <anon key>" -H "Authorization: Bearer <anon key>" \
--     -H "Content-Type: image/jpeg" --data-binary @photo.jpg
