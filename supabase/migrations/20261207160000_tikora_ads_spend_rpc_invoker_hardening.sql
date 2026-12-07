-- Ensure the privileged ad-spend RPC runs as the invoking service_role,
-- not as its owner. EXECUTE remains unavailable to anon/authenticated.
alter function public.ad_charge_campaign_spend(uuid,numeric,text,text,text,uuid) security invoker;
