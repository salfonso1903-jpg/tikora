-- Restore the table privilege needed by the admin moderation policy.
-- RLS still limits this update to trusted app_metadata administrators only.
grant update on public.advertiser_accounts to authenticated;
