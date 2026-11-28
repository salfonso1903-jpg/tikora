# TIKORA support center setup

The support UI and database migration are committed on `feature/tikora-video-suite`.
The Edge Function source is in `supabase/functions/support-ticket/index.ts`.

## One-time Supabase setup

1. Run `supabase/migrations/20261129_support_center.sql` in the Supabase SQL Editor.
2. Deploy the Edge Function from the repository root:
   `supabase functions deploy support-ticket`
3. Supabase provides `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions. Never put the service-role key in the app or GitHub.
4. For AI first replies, set the Edge Function secret `OPENAI_API_KEY`.
5. For email notifications, verify a sender domain in Resend, then set `RESEND_API_KEY` and `SUPPORT_FROM_EMAIL` (for example, `TIKORA Destek <destek@your-verified-domain.com>`). The recipient defaults to the configured support admin address; optionally set `SUPPORT_ADMIN_EMAIL`.

Example secret command (run locally; do not commit secret values):
`supabase secrets set OPENAI_API_KEY=... RESEND_API_KEY=... SUPPORT_FROM_EMAIL='TIKORA Destek <destek@your-domain.com>' SUPPORT_ADMIN_EMAIL=07alfonso15@gmail.com`

## What happens

- Every authenticated user can create and view only their own tickets.
- The configured support administrator can view all tickets and update their status.
- After a ticket is saved, the app calls the Edge Function. If an OpenAI key is configured, it generates a cautious Turkish first reply; otherwise a safe acknowledgement is saved.
- If Resend is configured with a verified sender, an email is sent to the support administrator for each new ticket.
- If optional provider secrets are absent, ticket creation still works; AI and email are not silently claimed as active.

## Admin access

The support inbox is visible only when the signed-in TIKORA account email is exactly `07alfonso15@gmail.com`. The SQL row-level security policy enforces the same check. This address is used for admin authorization and the default notification recipient.
