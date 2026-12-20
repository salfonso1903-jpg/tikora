-- TIKORA PLAY moderation and owner-controlled admin review
-- Additive only: existing posts, profiles, media and social features are preserved.

create table if not exists public.tikora_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  role text not null default 'admin' check (role in ('owner','admin','moderator')),
  created_at timestamptz not null default now()
);
alter table public.tikora_admins enable row level security;
grant select on public.tikora_admins to authenticated;

create or replace function private.tikora_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.tikora_admins a
    where a.user_id = (select auth.uid())
  );
$$;
revoke all on function private.tikora_is_admin() from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.tikora_is_admin() to authenticated;

-- Keep license evidence private: only the uploader and TIKORA administrators can read it.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values (
  'tikora-rights-evidence',
  'tikora-rights-evidence',
  false,
  10485760,
  array['application/pdf','image/jpeg','image/png','image/webp']::text[]
)
on conflict (id) do nothing;

drop policy if exists tikora_rights_evidence_insert_own on storage.objects;
create policy tikora_rights_evidence_insert_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'tikora-rights-evidence'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
drop policy if exists tikora_rights_evidence_read_own_or_admin on storage.objects;
create policy tikora_rights_evidence_read_own_or_admin on storage.objects
  for select to authenticated
  using (
    bucket_id = 'tikora-rights-evidence'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or private.tikora_is_admin()
    )
  );
drop policy if exists tikora_rights_evidence_delete_own on storage.objects;
create policy tikora_rights_evidence_delete_own on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'tikora-rights-evidence'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists tikora_admins_read_admins on public.tikora_admins;
create policy tikora_admins_read_admins on public.tikora_admins
  for select to authenticated using (private.tikora_is_admin());

create or replace function public.tikora_is_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select private.tikora_is_admin();
$$;
revoke all on function public.tikora_is_admin() from public, anon;
grant execute on function public.tikora_is_admin() to authenticated;

-- Grant the explicitly nominated owner account administrator access.
insert into public.tikora_admins(user_id, email, role)
select u.id, u.email, 'owner'
from auth.users u
where lower(u.email) = lower('s.alfonso1903@gmail.com')
on conflict (user_id) do update
set email = excluded.email, role = 'owner';

-- Extend the PLAY taxonomy without changing existing content.
alter table public.tikora_play_rights
  drop constraint if exists tikora_play_rights_content_kind_check;
alter table public.tikora_play_rights
  add constraint tikora_play_rights_content_kind_check
  check (content_kind = any (array[
    'video','shorts','movie','series','cartoon','music','music_video',
    'podcast','trailer','documentary','sports','gaming','education','other'
  ]::text[]));

alter table public.tikora_play_rights
  add column if not exists auto_flags text[] not null default '{}',
  add column if not exists review_reason text,
  add column if not exists reviewed_at timestamptz,
  add column if not exists reviewed_by uuid references auth.users(id) on delete set null,
  add column if not exists evidence_storage_path text;
create index if not exists tikora_play_rights_review_queue_idx
  on public.tikora_play_rights(status, created_at desc);

-- Uploaders may register rights, but cannot approve their own content.
drop policy if exists "Users update rights for own PLAY uploads" on public.tikora_play_rights;
grant select, update on public.tikora_play_rights to authenticated;
drop policy if exists tikora_play_admin_read_all_rights on public.tikora_play_rights;
create policy tikora_play_admin_read_all_rights on public.tikora_play_rights
  for select to authenticated using (private.tikora_is_admin());
drop policy if exists tikora_play_admin_review_rights on public.tikora_play_rights;
create policy tikora_play_admin_review_rights on public.tikora_play_rights
  for update to authenticated
  using (private.tikora_is_admin())
  with check (private.tikora_is_admin());

-- Keep reports private to reporters while allowing verified administrators to review them.
alter table public.reports
  add column if not exists report_type text not null default 'general',
  add column if not exists claimant_email text,
  add column if not exists work_title text,
  add column if not exists evidence_url text,
  add column if not exists reviewed_at timestamptz,
  add column if not exists reviewed_by uuid references auth.users(id) on delete set null,
  add column if not exists resolution text;
create index if not exists tikora_reports_review_queue_idx
  on public.reports(status, created_at desc);
grant select, update on public.reports to authenticated;
drop policy if exists tikora_reports_admin_read on public.reports;
create policy tikora_reports_admin_read on public.reports
  for select to authenticated using (private.tikora_is_admin());
drop policy if exists tikora_reports_admin_update on public.reports;
create policy tikora_reports_admin_update on public.reports
  for update to authenticated
  using (private.tikora_is_admin())
  with check (private.tikora_is_admin());

-- Content with pending or removed rights cannot leak into the ordinary feed.
-- The owner can still see their own post while the admin review is pending.
create or replace function private.tikora_play_post_visible(p_post_id uuid, p_owner_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    p_owner_id = (select auth.uid())
    or not exists (
      select 1
      from public.tikora_play_rights r
      where r.post_id = p_post_id
        and r.status <> 'active'
    );
$$;
revoke all on function private.tikora_play_post_visible(uuid, uuid) from public, anon;
grant execute on function private.tikora_play_post_visible(uuid, uuid) to authenticated;
drop policy if exists tikora_hide_unapproved_play_posts on public.posts;
create policy tikora_hide_unapproved_play_posts on public.posts
  as restrictive for select to authenticated
  using (private.tikora_play_post_visible(id, user_id));

comment on table public.tikora_admins is
  'Privileged TIKORA moderation accounts; membership is managed only by trusted database migrations.';
comment on column public.tikora_play_rights.auto_flags is
  'Pre-publication metadata/rules flags. Not a substitute for audio/video fingerprint matching.';
