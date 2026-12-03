-- TIKORA şikâyet kayıtları. Mevcut uygulama ve canlı tablo sütunlarıyla uyumludur.
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reported_user_id uuid references auth.users(id) on delete cascade,
  post_id uuid,
  reason text not null,
  details text,
  status text default 'pending',
  created_at timestamptz default now()
);
alter table public.reports add column if not exists reported_user_id uuid references auth.users(id) on delete cascade;
alter table public.reports add column if not exists post_id uuid;
alter table public.reports add column if not exists details text;
alter table public.reports enable row level security;
drop policy if exists "Users can submit reports" on public.reports;
drop policy if exists "Users can view own reports" on public.reports;
drop policy if exists reports_insert on public.reports;
drop policy if exists reports_select on public.reports;
drop policy if exists tikora_report_insert on public.reports;
create policy reports_insert on public.reports for insert to authenticated with check (auth.uid() = reporter_id);
create policy reports_select on public.reports for select to authenticated using (auth.uid() = reporter_id);
