CREATE TABLE IF NOT EXISTS public.tikora_login_rate_limits (
  scope text NOT NULL CHECK (scope IN ('ip','ip_username')),
  key_hash text NOT NULL CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  window_started_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  PRIMARY KEY (scope,key_hash)
);
ALTER TABLE public.tikora_login_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.tikora_login_rate_limits FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.tikora_login_rate_limits TO service_role;

CREATE OR REPLACE FUNCTION public.tikora_allow_username_login(p_ip_hash text, p_username_hash text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE v_ip_attempts integer; v_pair_attempts integer; v_pair_hash text;
BEGIN
  IF p_ip_hash IS NULL OR p_ip_hash !~ '^[0-9a-f]{64}$'
     OR p_username_hash IS NULL OR p_username_hash !~ '^[0-9a-f]{64}$' THEN RETURN false; END IF;
  v_pair_hash := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_ip_hash || ':' || p_username_hash,'UTF8')),'hex');
  INSERT INTO public.tikora_login_rate_limits(scope,key_hash,window_started_at,attempts)
  VALUES ('ip',p_ip_hash,pg_catalog.now(),1)
  ON CONFLICT(scope,key_hash) DO UPDATE
    SET attempts = CASE WHEN public.tikora_login_rate_limits.window_started_at < pg_catalog.now() - interval '5 minutes' THEN 1 ELSE public.tikora_login_rate_limits.attempts + 1 END,
        window_started_at = CASE WHEN public.tikora_login_rate_limits.window_started_at < pg_catalog.now() - interval '5 minutes' THEN pg_catalog.now() ELSE public.tikora_login_rate_limits.window_started_at END
  RETURNING attempts INTO v_ip_attempts;
  INSERT INTO public.tikora_login_rate_limits(scope,key_hash,window_started_at,attempts)
  VALUES ('ip_username',v_pair_hash,pg_catalog.now(),1)
  ON CONFLICT(scope,key_hash) DO UPDATE
    SET attempts = CASE WHEN public.tikora_login_rate_limits.window_started_at < pg_catalog.now() - interval '15 minutes' THEN 1 ELSE public.tikora_login_rate_limits.attempts + 1 END,
        window_started_at = CASE WHEN public.tikora_login_rate_limits.window_started_at < pg_catalog.now() - interval '15 minutes' THEN pg_catalog.now() ELSE public.tikora_login_rate_limits.window_started_at END
  RETURNING attempts INTO v_pair_attempts;
  RETURN v_ip_attempts <= 30 AND v_pair_attempts <= 10;
END;
$function$;
REVOKE ALL ON FUNCTION public.tikora_allow_username_login(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tikora_allow_username_login(text,text) TO service_role;
