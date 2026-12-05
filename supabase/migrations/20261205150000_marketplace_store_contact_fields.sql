alter table public.marketplace_stores
  add column if not exists contact_email text,
  add column if not exists contact_phone text,
  add column if not exists company_phone text;
