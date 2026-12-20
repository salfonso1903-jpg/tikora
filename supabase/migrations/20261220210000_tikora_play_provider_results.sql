-- Persist third-party moderation provider results for TIKORA PLAY.
alter table public.tikora_play_rights
  add column if not exists moderation_status text not null default 'not_started',
  add column if not exists moderation_providers jsonb not null default '{}'::jsonb,
  add column if not exists moderation_findings jsonb not null default '[]'::jsonb,
  add column if not exists moderation_task_id text,
  add column if not exists acrcloud_file_id text,
  add column if not exists moderation_checked_at timestamptz,
  add column if not exists moderation_error text;

create index if not exists tikora_play_moderation_status_idx
  on public.tikora_play_rights(moderation_status, created_at desc);

comment on column public.tikora_play_rights.moderation_status is
  'Third-party provider state. A clean model result is not legal proof of ownership.';
comment on column public.tikora_play_rights.moderation_providers is
  'Provider submission/processing state for Hive visual moderation and ACRCloud audio fingerprint checks.';
comment on column public.tikora_play_rights.moderation_findings is
  'Sanitized moderation labels and rights-match metadata; do not store full provider response payloads.';
