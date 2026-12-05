# TIKORA Market Payment Safety Plan

Status: design and audit in progress. This document does not activate card payments.

## Non-negotiable release gates
- Keep all work isolated on `feature/tikora-marketplace-safety-controls`; do not merge to the app branch until reviewed and explicitly approved.
- Never expose iyzico API key/secret or Supabase service-role/secret keys in browser code, APK, Git history, logs, or chat.
- Do not accept a browser redirect or client-side success message as proof of payment.
- Do not release goods or mark an order paid until the server verifies the provider result and the signed webhook/result is reconciled.
- Do not send real payments until iyzico has approved the marketplace merchant, production credentials and seller onboarding model.

## Verified current-state findings
- Current Market UI says card payments are not configured.
- Current `marketplace_create_order` RPC creates an order and decrements stock before any payment succeeds. This is unsafe for a real payment flow and must be replaced with an expiring stock reservation/payment-attempt lifecycle before activation.
- Existing Edge Functions are `tikora-ai`, `delete-account`, `username-login`, and `jaas-token`. Do not overwrite them.
- Current marketplace order schema has no provider payment ID, idempotency key, payment-attempt state, webhook event ledger, refund ledger, seller submerchant key, or settlement reconciliation fields.
- Existing order items contain seller, product snapshot, quantity, and unit price. Seller allocation can be calculated server-side but must be checked against the provider's accepted marketplace contract and commission terms.

## Target payment lifecycle
1. Create order in a non-payable draft state and reserve stock atomically with an expiry; do not permanently decrement stock as a side effect of a pending order.
2. Create a unique payment attempt/idempotency key server-side. Repeated requests for the same order must return/reuse the existing active attempt rather than create another charge.
3. Recalculate totals, currency, seller allocations and commission from database rows on the server. Never trust client-provided prices, seller IDs, commission or payout amounts.
4. Create iyzico Checkout Form / marketplace payment from a Supabase Edge Function. Store credentials only as Supabase Edge Function secrets.
5. Persist provider request/response identifiers and safe audit metadata; redact card and personal data from logs.
6. Verify callback/webhook signatures using the current iyzico V3 scheme and verify the final payment with the provider API before marking paid. Process webhook events idempotently; tolerate retries and out-of-order delivery.
7. On confirmed payment, transition order once, commit stock reservation, and retain provider payment and item-transaction references.
8. On failure, expiry or cancellation, release reserved stock exactly once. Reconcile ambiguous network timeouts by querying provider status; never blindly retry a charge.
9. Refunds and seller payouts require server-side authorization, amount limits, provider confirmation and an immutable audit trail. Never treat a refund request as a completed refund.
10. Add daily reconciliation for local orders vs provider payments, refunds, submerchant transfers and settlement reports; alert on mismatches.

## Required tests before release
- successful 3DS payment; declined payment; abandoned checkout; expired reservation
- duplicate checkout tap and concurrent requests; duplicate and replayed webhook
- invalid signature; wrong merchant/payment/order mapping; amount/currency mismatch
- provider timeout before and after charge; retry/reconciliation without double charge
- stock contention, reservation expiry and rollback
- full/partial refund, duplicate refund request, refund failure
- multiple sellers in one basket; seller allocation sum plus platform commission equals captured total
- seller onboarding failure, missing/invalid submerchant key, payout reconciliation
- buyer/seller access-control tests and direct API/RLS abuse tests

## External dependencies and compliance
- iyzico marketplace merchant approval and written confirmation of the platform operator's eligibility.
- Production API credentials and V3 webhook signature activation.
- Approved seller onboarding requirements, payout timing, reserves/blockage, commission and refund rules.
- Turkish counsel/accountant review of marketplace seller terms, consumer information/withdrawal/refund policy, distance sales, invoices/commission accounting, KVKK privacy notice and data retention.
- Operational processes for prohibited products, seller verification, complaints, chargebacks, fraud and record retention.

## Current release decision
BLOCKED. No real payment integration can be safely activated until the lifecycle changes, provider approval, secrets, tests, reconciliation and legal/commercial documents are complete.
