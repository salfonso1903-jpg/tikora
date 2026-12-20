-- Real provider-backed TIKORA PLAY media quarantine and scan state.
-- Pending media remains in a private bucket; only clean or administrator-approved files are copied to the public media bucket.

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values (
  'tikora-play-quarantine',
  'tikora-play-quarantine',
  false,
  104857600,
  array[
    'video/mp4','video/quicktime','video/webm','video/x-matroska',
    'audio/mpeg','audio/mp4','audio/aac','audio/wav','audio/x-wav','audio/ogg','audio/webm','audio/x-m4a',
    'application/octet-stream'
  ]::text[]
)
on conflict(id) do update set public=false;

drop policy if exists tikora_play_quarantine_insert_own on storage.objects;
create policy tikora_play_quarantine_insert_own on storage.objects
for insert to authenticated
with check (
  bucket_id='tikora-play-quarantine'
  and (storage.foldername(name))[1]=(select auth.uid())::text
);

drop policy if exists tikora_play_quarantine_read_own_or_admin on storage.objects;
create policy tikora_play_quarantine_read_own_or_admin on storage.objects
for select to authenticated
using (
  bucket_id='tikora-play-quarantine'
  and (
    (storage.foldername(name))[1]=(select auth.uid())::text
    or private.tikora_is_admin()
  )
);

drop policy if exists tikora_play_quarantine_delete_own_or_admin on storage.objects;
create policy tikora_play_quarantine_delete_own_or_admin on storage.objects
for delete to authenticated
using (
  bucket_id='tikora-play-quarantine'
  and (
    (storage.foldername(name))[1]=(select auth.uid())::text
    or private.tikora_is_admin()
  )
);

alter table public.tikora_play_rights
  add column if not exists fingerprint_status text not null default 'not_started',
  add column if not exists visual_safety_status text not null default 'not_started',
  add column if not exists audio_safety_status text not null default 'not_started',
  add column if not exists text_safety_status text not null default 'not_started',
  add column if not exists scan_started_at timestamptz,
  add column if not exists scan_completed_at timestamptz,
  add column if not exists scan_provider_results jsonb not null default '{}'::jsonb,
  add column if not exists scan_error text,
  add column if not exists acrcloud_file_id text,
  add column if not exists hive_task_id text;

create index if not exists tikora_play_scan_queue_idx
  on public.tikora_play_rights(status, fingerprint_status, visual_safety_status, created_at desc);

comment on column public.tikora_play_rights.fingerprint_status is
  'ACRCloud music fingerprint status: not_started, pending, clear, flagged, error, unavailable.';
comment on column public.tikora_play_rights.visual_safety_status is
  'Hive visual moderation status: not_started, pending, clear, flagged, error, unavailable.';
comment on column public.tikora_play_rights.audio_safety_status is
  'Hive audio/speech moderation status: not_started, pending, clear, flagged, error, unavailable.';
comment on column public.tikora_play_rights.text_safety_status is
  'Hive text/OCR moderation status: not_started, pending, clear, flagged, error, unavailable.';
