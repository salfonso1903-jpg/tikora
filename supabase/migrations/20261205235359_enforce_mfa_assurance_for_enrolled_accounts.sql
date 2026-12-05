CREATE OR REPLACE FUNCTION private.tikora_mfa_access_allowed()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN false
    WHEN EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = auth.uid() AND f.status = 'verified')
      THEN COALESCE(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
    ELSE true
  END;
$function$;
REVOKE ALL ON FUNCTION private.tikora_mfa_access_allowed() FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.tikora_mfa_access_allowed() TO authenticated;

DO $migration$
DECLARE
  t record; fn regprocedure; ddl text; body_start integer; body_text text; body_pos integer; sig text;
  signatures text[] := ARRAY[
    'public.create_live_guest_invite(uuid,uuid,text)',
    'public.marketplace_create_order(jsonb,text,text,text)',
    'public.notify_live_followers(uuid)',
    'public.remove_live_guest(uuid)',
    'public.respond_live_guest_invite(uuid,boolean)',
    'public.tikora_clear_chat_for_me(uuid)',
    'public.tikora_delete_message_for_me(uuid)',
    'public.tikora_unsend_message(uuid)'
  ];
BEGIN
  FOR t IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
           WHERE n.nspname='public' AND c.relkind='r' AND c.relrowsecurity
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=t.relname AND policyname='tikora_require_aal2_when_mfa_enabled') THEN
      EXECUTE format('CREATE POLICY tikora_require_aal2_when_mfa_enabled ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (private.tikora_mfa_access_allowed()) WITH CHECK (private.tikora_mfa_access_allowed())',t.relname);
    END IF;
  END LOOP;
  FOREACH sig IN ARRAY signatures LOOP
    fn := to_regprocedure(sig);
    IF fn IS NULL THEN RAISE EXCEPTION 'Expected security function missing: %',sig; END IF;
    ddl := pg_get_functiondef(fn);
    IF position('private.tikora_mfa_access_allowed()' in ddl)=0 THEN
      body_start := position('AS $function$' in ddl)+length('AS $function$');
      body_text := substring(ddl from body_start);
      body_pos := position(E'\nbegin' in lower(body_text));
      IF body_pos=0 THEN RAISE EXCEPTION 'Could not locate function body BEGIN in %',sig; END IF;
      ddl := overlay(ddl placing E'\n  IF auth.role() = ''authenticated'' AND NOT private.tikora_mfa_access_allowed() THEN\n    RAISE EXCEPTION ''Additional verification required'';\n  END IF;' from body_start+body_pos+length(E'\nbegin') for 0);
      EXECUTE ddl;
    END IF;
  END LOOP;
END;
$migration$;
