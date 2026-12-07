# TIKORA feature foundations (seller handoff)

This branch adds a source-controlled foundation only. It does not change the live Supabase database, deploy functions, enable purchases, or create a cash payout path.

## Virtual coins and gifts
- `coin_wallets` stores a user's virtual coin balance.
- `coin_ledger` records every balance movement for auditability.
- `creator_gift_events` records gift transfers between users.
- `tikora_claim_daily_coins()` grants a small daily free coin allowance once per UTC day.
- `tikora_send_virtual_gift()` validates the active gift catalog, checks balance, and transfers virtual coins in one database transaction.
- Existing `creator_gifts_catalog` remains the catalog source. Gifts stay disabled until an operator activates catalog entries.
- No payment provider, paid coin pack, cash value, withdrawal, or real-money creator earning is enabled.

## Blue verification tick
The project already contains the verification foundation:
- `profiles.is_verified` is the public verified flag.
- `verification_requests` stores applications and their pending/approved/rejected status.
- A database trigger prevents a normal signed-in user from granting themselves a verified or founder entitlement.
- The first-100 launch entitlement logic already assigns the launch badge under its existing rules.
- Approval/rejection remains an operator/admin action; no self-service approval is introduced.

## Performance work
The feed now calls `tikora_get_post_stats(uuid[])` for a single batched response containing like counts, comment counts, and the signed-in user's like state for up to 50 visible post IDs. A compatibility fallback preserves the old query path until the accompanying migration is applied.

## Activation checklist for a future owner
1. Review and apply the migration in a staging Supabase project first.
2. Configure admin-only controls for gift catalog activation and verification decisions.
3. Decide the daily free coin allowance and gift catalog/prices.
4. Run security/RLS tests and concurrency tests for daily claims and gift transfers.
5. If real-money purchases or payouts are desired later, separately add a payment provider, server-side receipt verification, compliance/KYC, tax and payout controls. None of those are included here.
