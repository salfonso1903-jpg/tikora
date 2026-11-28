# Username login setup

1. Run `supabase/migrations/20261129_username_login.sql` in the Supabase SQL Editor.
2. Deploy the `username-login` Edge Function from `supabase/functions/username-login/index.ts`.
3. Supabase Edge Functions provide SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY automatically in the project environment.
4. Rebuild the Android app after the function is deployed.

The lookup RPC is executable only by service_role; it does not expose account email addresses to app users.
