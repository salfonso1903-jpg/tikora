-- Trusted server-only wallet and campaign charge operations.
-- No client can call these RPCs with anon/authenticated privileges.
create or replace function public.ad_post_wallet_entry(
  p_advertiser_id uuid,
  p_entry_type text,
  p_amount numeric,
  p_idempotency_key text,
  p_reference_id text default null,
  p_description text default null,
  p_metadata jsonb default '{}'::jsonb
) returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
  v_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
begin
  if v_role <> 'service_role' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_entry_type not in ('purchase_credit','campaign_spend','refund','admin_adjustment','reversal')
     or p_amount = 0 or p_idempotency_key is null or length(p_idempotency_key) < 8 then
    raise exception 'invalid wallet entry';
  end if;
  insert into public.ad_wallet_ledger(
    advertiser_id, entry_type, amount, status, idempotency_key,
    reference_id, description, metadata, posted_at
  ) values (
    p_advertiser_id, p_entry_type, p_amount, 'posted', p_idempotency_key,
    p_reference_id, p_description, coalesce(p_metadata,'{}'::jsonb), now()
  )
  on conflict (idempotency_key) do nothing
  returning id into v_id;
  if v_id is null then
    select id into v_id from public.ad_wallet_ledger where idempotency_key=p_idempotency_key;
  end if;
  return v_id;
end;
$$;

create or replace function public.ad_charge_campaign_spend(
  p_campaign_id uuid,
  p_amount numeric,
  p_event_key text,
  p_event_type text default 'impression',
  p_placement text default 'feed',
  p_viewer_id uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
  v_campaign public.ad_campaigns%rowtype;
  v_advertiser_id uuid;
  v_balance numeric(12,2);
  v_today_spend numeric(12,2);
  v_entry uuid;
begin
  if v_role <> 'service_role' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_amount <= 0 or p_event_key is null or length(p_event_key) < 8
     or p_event_type not in ('impression','click','video_view')
     or p_placement not in ('feed','reels','stories') then
    raise exception 'invalid ad event';
  end if;

  -- Idempotency: repeated delivery callbacks never charge twice.
  if exists(select 1 from public.ad_events where event_key=p_event_key) then
    return jsonb_build_object('accepted',false,'duplicate',true);
  end if;

  select * into v_campaign
  from public.ad_campaigns
  where id=p_campaign_id
  for update;
  if not found or v_campaign.status <> 'approved'
     or now() < v_campaign.starts_at or now() >= v_campaign.ends_at
     or not (p_placement = any(v_campaign.placement))
     or v_campaign.spent_amount + p_amount > v_campaign.total_budget then
    return jsonb_build_object('accepted',false,'reason','campaign_not_eligible');
  end if;

  v_advertiser_id := v_campaign.advertiser_id;
  select coalesce(sum(amount),0) into v_balance
  from public.ad_wallet_ledger
  where advertiser_id=v_advertiser_id and status='posted';

  select coalesce(sum(abs(amount)),0) into v_today_spend
  from public.ad_wallet_ledger
  where advertiser_id=v_advertiser_id and status='posted'
    and entry_type='campaign_spend'
    and reference_id=p_campaign_id::text
    and created_at >= date_trunc('day', now());

  if v_balance < p_amount
     or v_today_spend + p_amount > v_campaign.daily_budget
     or v_campaign.spent_amount + p_amount > v_campaign.total_budget then
    return jsonb_build_object('accepted',false,'reason','budget_or_balance_limit');
  end if;

  insert into public.ad_events(campaign_id,event_type,viewer_id,event_key,placement)
  values(p_campaign_id,p_event_type,p_viewer_id,p_event_key,p_placement);

  v_entry := public.ad_post_wallet_entry(
    v_advertiser_id,'campaign_spend',-p_amount,
    'ad-spend:'||p_event_key,p_campaign_id::text,
    'Reklam gösterim harcaması',
    jsonb_build_object('campaign_id',p_campaign_id,'event_type',p_event_type,'placement',p_placement)
  );

  update public.ad_campaigns
  set spent_amount=spent_amount+p_amount, updated_at=now()
  where id=p_campaign_id;

  return jsonb_build_object('accepted',true,'ledger_entry_id',v_entry);
end;
$$;

revoke all on function public.ad_post_wallet_entry(uuid,text,numeric,text,text,text,jsonb) from public, anon, authenticated;
revoke all on function public.ad_charge_campaign_spend(uuid,numeric,text,text,text,uuid) from public, anon, authenticated;
grant execute on function public.ad_post_wallet_entry(uuid,text,numeric,text,text,text,jsonb) to service_role;
grant execute on function public.ad_charge_campaign_spend(uuid,numeric,text,text,text,uuid) to service_role;

comment on function public.ad_charge_campaign_spend is
  'Atomic, idempotent server-only ad spend and event write; checks campaign approval, dates, placement, daily and total budgets, and advertiser wallet balance.';

-- Stories are supported by the campaign UI and must also be accepted by event records.
alter table public.ad_events drop constraint if exists ad_events_placement_check;
alter table public.ad_events add constraint ad_events_placement_check
  check (placement = any (array['feed'::text,'reels'::text,'stories'::text]));
