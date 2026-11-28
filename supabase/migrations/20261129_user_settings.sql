-- TIKORA account preferences used by the settings screen.
create table if not exists public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  private_account boolean not null default false,
  allow_messages boolean not null default true,
  notifications_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.user_settings enable row level security;
drop policy if exists "Users read own settings" on public.user_settings;
create policy "Users read own settings" on public.user_settings
  for select to authenticated using (auth.uid() = user_id);
drop policy if exists "Users insert own settings" on public.user_settings;
create policy "Users insert own settings" on public.user_settings
  for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Users update own settings" on public.user_settings;
create policy "Users update own settings" on public.user_settings
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
