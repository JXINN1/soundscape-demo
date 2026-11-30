-- Soundscape Field 04 — photo storage (Supabase Storage). Run AFTER 0002.
-- Guarded: does nothing on a Postgres without Supabase's storage schema (e.g. local tests).
--
-- Buckets
--   memory-photos  PRIVATE. Path: <auth.uid()>/<soundmark id>/<file>.jpg. Only the owner can read/write/delete.
--                  The app shows these through short-lived signed URLs.
--   drop-photos    PUBLIC read. Path: <auth.uid()>/<drop request id>.jpg. A copy is uploaded ONLY when the user
--                  explicitly ticks "include my photo" while publishing. Only the owner can write/delete.
-- The client re-encodes every photo through a canvas before upload, which drops EXIF metadata (incl. GPS).

do $st$
begin
  if not exists (select 1 from pg_namespace where nspname = 'storage') then
    raise notice 'storage schema not found; skipping photo bucket setup';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('memory-photos', 'memory-photos', false, 2097152, array['image/jpeg', 'image/webp']),
         ('drop-photos', 'drop-photos', true, 2097152, array['image/jpeg', 'image/webp'])
  on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

  execute 'drop policy if exists "memory photos: owner read" on storage.objects';
  execute 'drop policy if exists "memory photos: owner insert" on storage.objects';
  execute 'drop policy if exists "memory photos: owner update" on storage.objects';
  execute 'drop policy if exists "memory photos: owner delete" on storage.objects';
  execute 'drop policy if exists "drop photos: owner insert" on storage.objects';
  execute 'drop policy if exists "drop photos: owner delete" on storage.objects';

  execute $p$create policy "memory photos: owner read" on storage.objects for select to authenticated
    using (bucket_id = 'memory-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
  execute $p$create policy "memory photos: owner insert" on storage.objects for insert to authenticated
    with check (bucket_id = 'memory-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
  execute $p$create policy "memory photos: owner update" on storage.objects for update to authenticated
    using (bucket_id = 'memory-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
  execute $p$create policy "memory photos: owner delete" on storage.objects for delete to authenticated
    using (bucket_id = 'memory-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;

  -- Public bucket: reads are served by the public URL; writes and deletes are owner-only.
  execute $p$create policy "drop photos: owner insert" on storage.objects for insert to authenticated
    with check (bucket_id = 'drop-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
  execute $p$create policy "drop photos: owner delete" on storage.objects for delete to authenticated
    using (bucket_id = 'drop-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
end $st$;
