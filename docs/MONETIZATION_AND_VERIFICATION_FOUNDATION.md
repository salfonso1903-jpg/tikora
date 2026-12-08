# TIKORA monetization and verification foundations

This branch adds an additive database migration only. It does not enable purchases, payouts, or automatic verification, and it does not change the production database.

## Coins and gifts
- `creator_coin_wallets`: one balance row per account; balances cannot be negative.
- `creator_coin_ledger`: append-only transaction history with per-user idempotency keys.
- Authenticated users can read only their own wallet and ledger. Client-side writes are revoked; future credit/debit operations must be implemented in trusted server-side code with transaction locking and idempotency.
- Existing `creator_gifts_catalog`, `creator_gift_transactions`, `creator_earnings_ledger`, and `creator_payout_requests` are retained. No payment provider is configured.
- Free daily coin rewards, gift sending, creator coin receipts, and any conversion to real-money earnings are NOT activated by this migration. Real-money payout requires separate payment-provider, identity, compliance, and operational setup.

## Blue verification tick
- Existing `profiles.is_verified`, `verification_requests`, and protection against self-verification are retained.
- Adds reviewer, review timestamp, admin note, a moderation queue index, and a restricted audit log.
- Approval/rejection/revocation must be performed by a trusted admin-only server function; never by the client. No public admin credentials or bypass are added.
- Existing first-100 launch entitlement behavior is not modified.

## Deployment
1. Review and test this migration in a disposable/staging Supabase project.
2. Deploy server-side admin review and coin ledger operations with service-role secrets held only in Supabase secrets.
3. Add UI only after API contracts and admin authorization are tested.
4. Configure payment provider and payout compliance separately if the buyer chooses to monetize.
