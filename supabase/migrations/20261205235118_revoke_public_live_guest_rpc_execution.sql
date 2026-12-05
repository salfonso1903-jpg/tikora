REVOKE EXECUTE ON FUNCTION public.create_live_guest_invite(uuid, uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.remove_live_guest(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.respond_live_guest_invite(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_live_guest_invite(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_live_guest(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.respond_live_guest_invite(uuid, boolean) TO authenticated;
