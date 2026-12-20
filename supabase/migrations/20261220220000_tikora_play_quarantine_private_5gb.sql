-- TIKORA PLAY: uploads stay private until rights and safety checks pass.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values (
  'tikora-play-quarantine',
  'tikora-play-quarantine',
  false,
  5368709120,
  array[
    'video/mp4','video/quicktime','video/webm','video/x-matroska',
    'video/avi','video/x-msvideo','video/mpeg','video/ogg','video/3gpp',
    'video/x-ms-wmv','audio/mpeg','audio/mp4','audio/aac','audio/wav',
    'audio/x-wav','audio/ogg','audio/webm','audio/x-m4a','audio/flac','audio/x-flac',
    'application/octet-stream'
  ]::text[]
)
on conflict (id) do update
set public = false,
    file_size_limit = 5368709120,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists tikora_play_quarantine_insert_own on storage.objects;
create policy tikora_play_quarantine_insert_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'tikora-play-quarantine'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists tikora_play_quarantine_read_own_or_admin on storage.objects;
create policy tikora_play_quarantine_read_own_or_admin on storage.objects
  for select to authenticated
  using (
    bucket_id = 'tikora-play-quarantine'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or private.tikora_is_admin()
    )
  );

drop policy if exists tikora_play_quarantine_delete_own_or_admin on storage.objects;
create policy tikora_play_quarantine_delete_own_or_admin on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'tikora-play-quarantine'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or private.tikora_is_admin()
    )
  );
