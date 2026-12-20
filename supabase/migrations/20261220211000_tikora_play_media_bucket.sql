-- Separate PLAY media from ordinary profile/feed media so long uploads have independent limits.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values (
  'tikora-play-media',
  'tikora-play-media',
  true,
  5368709120,
  array['video/mp4','video/quicktime','video/webm','video/x-matroska','video/avi','audio/mpeg','audio/mp4','audio/aac','audio/wav','audio/x-wav','audio/ogg','audio/webm','audio/x-m4a']::text[]
)
on conflict (id) do update
set public = true,
    file_size_limit = greatest(storage.buckets.file_size_limit, excluded.file_size_limit),
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists tikora_play_media_public_read on storage.objects;
create policy tikora_play_media_public_read on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'tikora-play-media');

drop policy if exists tikora_play_media_owner_insert on storage.objects;
create policy tikora_play_media_owner_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'tikora-play-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists tikora_play_media_owner_update on storage.objects;
create policy tikora_play_media_owner_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'tikora-play-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'tikora-play-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists tikora_play_media_owner_delete on storage.objects;
create policy tikora_play_media_owner_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'tikora-play-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
