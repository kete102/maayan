# Checkout launch status

Status: **NO-GO**. This document tracks verified progress, not authorization to deploy or open sales.

Use the [environment setup checklist](launch-operations.md#environment-setup) to check each Railway service's build and runtime configuration.

## Verified locally

- The five existing negative checkout integration scenarios passed, with fixture cleanup.
- The reserved discount, changed payload, different browser, and inactive checkout scenarios passed twice using local database fixtures. Each checks that the original order and stock reservation are unchanged. The reserved-code test also checks the discount reservation.
- Checkout request tests cover invalid JSON, missing fields, quantity, postal code, destination, origin, browser credentials, rate limiting, and mapped temporary provider errors. Provider failures are mocked, not end-to-end tests.
- `pnpm test`: 226 tests passed, with eight opt-in integration tests skipped by default; the Stripe test-mode session and webhook tests were also run separately. `pnpm exec tsc --noEmit`, targeted lint and `pnpm build` passed. The full database suite still has known failures with preexisting local fixtures.
- Local concurrency checks cover stock, discounts, checkout idempotency, webhook delivery, reconciliation, and order notifications.
- The launch date controls new checkout orders in every environment. There is no checkout environment kill switch; webhook handling does not depend on this date.
- The sales landing follows the launch date in all environments. Before sales open, the waitlist remains available; once open, the landing shows Origen and both the waitlist page and registration API close. Existing waitlist email processing is unaffected. Since the launch date has passed, deploying this branch will show the sales landing and allow new checkout attempts without a separate switch.
- The landing reads the active `origen` product through a public, uncached RPC. Available stock subtracts every active reservation, even one whose local expiry has passed; checkout remains authoritative and a product-query failure offers no purchase button. Migration `20261201140000_storefront_product_availability.sql` was verified in the linked remote migration history on 1 December. Verify the actual production product data and public Supabase key before launch.
- The existing `/images/bible-navy-leather.png` is a known provisional image and is deliberately suppressed in the launch landing and cart. Two approved photos are tracked in `public/` and referenced by the local seed. Production product paths must be updated after the deployment containing those files, with explicit approval; verify the visual result and product details before opening sales.
- Checkout requires an explicit adult confirmation in the form and API. This is a self-declaration, not proof of age; it is not persisted as evidence of consent. The client fingerprint excludes this field to preserve existing attempts.
- New Stripe Checkout sessions use the order's email as the prefilled customer email and `payment_intent_data.receipt_email`. Stripe says this triggers a payment receipt for successful live payments regardless of the account's successful-payment email setting; automatic receipts do not send for test payments. This is not an invoice, a verified order confirmation, or a seller notification. Configure and verify the Stripe dashboard's personal successful-payment alerts and public business details before relying on them. The app's order email outbox remains unscheduled; avoid duplicate emails if it is later enabled. This changes Stripe session creation parameters: before rollout, account for existing open or ambiguous checkout attempts using the same idempotency key.
- On 1 December, the owner reported completing the Stripe dashboard setup; delivery and personal alert settings have not been independently verified. Do not deploy until the owner approves and launch checks pass: the checkout has no separate environment switch.
- Stripe session creation requests card-only eligibility and disables customer-entered promotion codes. A real Stripe test-mode session was created, verified as card-only with the expected total and currency, and expired without payment. This verifies the installed SDK and test account behavior, not payment or webhook delivery.
- An authenticated retry reuses its order's persisted shipping amount before attempting a new Sendcloud quote. The database RPC still checks the browser credentials, request hash, and order status before recovering the order.
- The webhook verifies signatures and retrieves the current Stripe session and PaymentIntent before processing. Its database RPC serializes duplicate events and atomically updates the order, reservations, and event; failed attempts remain retryable. Asynchronous payment events still return a retryable error and are not supported.
- Targeted webhook pgTAP tests passed (34 assertions). A signed endpoint integration test passed against local Supabase with Stripe retrieval mocked, covering a temporary failure, retry, duplicate delivery, and expiration. No real Stripe session or payment was created by this test.
- Stripe CLI test-mode events were forwarded with real Stripe signatures to the local webhook: a simulated card payment marked an isolated order paid, consumed its reservation, and enqueued both notifications; an independently created test session expired and released its reservation. Both orders initially lacked a persisted session ID, which the webhook recovered. Duplicate deliveries were idempotent. No real payment or email was sent. The paid session came from the CLI, not the storefront checkout form.
- A real-browser run reached a successful Stripe test-card payment from the storefront, received the signed webhook, consumed stock and queued both notifications. Sendcloud quotes and Redis rate limiting were simulated; Resend was disabled. The runner reported PASS after deleting its isolated local fixture, but did not exit until its orphaned Stripe CLI listener was stopped separately. Fix and retest listener cleanup before relying on unattended execution. This does not verify production credentials, real shipping, email delivery or live payments.
- The authenticated reconciliation endpoint processes up to five pending orders per execution. Leases and database locks prevent workers from claiming the same order concurrently. It checks Stripe before applying the same transactional order transitions as the webhook; missing sessions and uncertain payments retain reservations. Local pgTAP, integration, and concurrency tests pass with Stripe mocked.
- Paid orders enqueue customer and internal notifications transactionally. A protected worker persists the exact email payload and uses a per-notification Resend idempotency key before delivery. A local integration test with Resend mocked covers a failed attempt and retry without altering the paid order. The worker is **not scheduled** and no real email delivery has been verified.
- The success and cancel pages are non-indexable and do not display order information or claim a confirmed payment. They are not yet integrated with authorized order status.
- A guest checkout form validates one product with at most two units, requests an estimated shipping quote, and redirects to Stripe only after server-side order creation. The server remains authoritative for the final price. The form was exercised in a real browser with mocked checkout APIs (same attempt id on a repeated submit, a new one after a stale-attempt error, support link on errors); this is not a real Stripe end-to-end test.
- The checkout form no longer stores an attempt in the browser, uses Web Locks or offers any recovery by browser or email. Each open page keeps one in-memory attempt id: repeating the same submit reuses its order and Stripe session, while a new page or a stale-attempt error starts a new attempt. Attempt data stored by earlier versions (`maayan_checkout_attempt_v1`) is removed when the checkout page loads. Every checkout error points the customer to info@maayan.shop. See "Purchase retries and support".

## Blocking work

- [ ] Verify the Railway storefront in preview with test credentials. At cutover confirm the custom domain, `APP_URL`, Stripe webhook destination and signing secret all refer to the intended deployment.
- [ ] Hand off the daily waitlist schedule. Approve a separate frequency and monitoring for reconciliation and order emails before enabling those jobs.
- [ ] Complete the legal and tax review before opening sales; the user clarified that only the visual review is deferred.
- [ ] Replace the provisional product image and confirm production product details and price. The user will perform the visual review after the landing and related changes are complete.
- [ ] Validate the manual fulfillment, refund and incident procedure in `docs/launch-operations.md` before accepting orders; Sendcloud does not replace payment verification, reconciliation or invoicing.
- Fix and verify the browser-to-Stripe test runner's orphaned listener cleanup so it exits without intervention. Validate remaining webhook scenarios with real Stripe test sessions and events, including amount/currency discrepancies, delayed events and provider timeouts.
- Verify reconciliation with Stripe test, establish an operational schedule, and provide intervention for missing sessions and payments requiring refunds. Active reservations count against stock even after their local expiry until released.
- Schedule and monitor the notification worker, verify real test delivery and mobile rendering, establish an operational procedure for `needs_review`, and review the retention of unsent personal data.
- Verify the checkout form, shipping quote, discount UX, accessibility, mobile layout and the retry behavior described in "Purchase retries and support" in a real browser and Stripe test. Obtain the user's final visual review after the landing and related changes are complete.
- Fix database tests to run independently of preexisting data. `pnpm test:db:all` currently fails at the pgTAP stage because fixture product IDs already exist and a waitlist test assumes no other stock reservations. No existing data was removed. The concurrency runner now includes the idempotency test.
- Verify Stripe test sessions and complete end-to-end, concurrency, security, and production-readiness checks before requesting explicit deployment and sales approval.

## Legal and tax review: technical findings

This is a technical comparison, not legal or tax advice. The owner and qualified advisers must confirm the actual business arrangements, applicable obligations, and final wording before sales. Do not treat this list as a complete legal audit.

- [ ] **Shipping coverage and timing:** the owner confirmed mainland Spain only, dispatch to the carrier within one business day and an estimated delivery of 2–3 business days from purchase, depending on the carrier. Checkout and terms show the estimate; checkout rejects postal prefixes 07, 35, 38, 51 and 52. Review the complete purchase flow before launch.
- [ ] **Promotion consent:** `content/legal/promotion-terms.md` lists acceptance of commercial communications as a participation requirement, whereas the waitlist form presents that checkbox as optional. Confirm the intended promotion rules and review the published terms against how codes have already been offered; do not silently change existing participants' rights.
- [ ] **Purchase process and records:** the form and server now require an adult self-declaration; the first button opens Stripe rather than completing payment. Review the final Stripe-hosted payment button and whether the complete flow satisfies applicable legal requirements. Terms promise an order confirmation and invoice; Stripe's receipt alone does not establish either. Establish and verify the order confirmation, invoicing and recordkeeping process before sales.
- [ ] **Privacy and providers:** publish the revised hosting disclosure with the Railway cutover. Check browser requests and hosting integrations on the target deployment against the policy, and review provider roles, contracts, transfers, retention and deletion with the owner.
- [ ] **Seller and tax details:** independently verify seller identification, required contact/address details, tax registration and the invoicing/IVA treatment. The terms say prices include applicable IVA; the code and documents alone cannot establish whether the business's fiscal arrangements or that wording are correct.
- [ ] **Product and returns:** confirm the real product, price, first-edition quantity, fulfillment times and returns procedure, including whether personalization is offered at launch. Review the existing cancellation and warranty wording with qualified advice rather than assuming it matches every product.

## Local integration test safety

`scripts/test-checkout-retries.sh` targets the local database and `http://localhost:3000`. Before running it, verify that the running application uses only the local database and Stripe test credentials; set `CHECKOUT_LOCAL_SERVER_VERIFIED=1` to acknowledge that verification. The script also checks the local environment file for a Stripe test key, but it cannot independently verify every setting of an already running server. Fixtures are preserved if an unexpected order or a potentially created session is detected; reconcile those before cleanup.

The two specified local orders (`6c36f182-71be-4eb0-bb67-cb5a3f679421` and `80d9d66b-f3fa-4796-9a31-9a9e163a2fdf`) were checked against Stripe test: both sessions were expired and unpaid, with matching references and no PaymentIntent. Their reservations were released through the transactional function and the orders are cancelled; the records and associated product were retained. Eleven other local pending orders were identified: eight have no persisted session and three have test sessions independently verified as expired and unpaid. Those eleven were not modified.

Do not delete existing local test orders or sessions until their Stripe state has been checked. Do not modify production or enable real payments without explicit authorization.

For the signed webhook integration test, run `RUN_LOCAL_WEBHOOK_INTEGRATION=1 node --env-file=.env.development.local node_modules/vitest/vitest.mjs run tests/integration/stripe-webhook.test.ts`. It requires local Supabase, validates the configured Stripe key is a test key, mocks Stripe retrieval, and uses synthetic session IDs. It does not contact Stripe.

The migration `20261201090000_process_stripe_checkout_events.sql` has been applied to local Supabase only. A payment with an unavailable or inconsistent reservation becomes `pending_refund`; this requires manual investigation. An expired session with a PaymentIntent that is not confirmed cancelled remains reserved until safely reconciled.

## Worker scheduling readiness

Each [Railway cron job](https://docs.railway.com/cron-jobs) needs its own service with the repository root as its source. Use Node 24, install with `pnpm install --frozen-lockfile`, set the worker build command to `pnpm typecheck:workers`, and use the start command below. Railway schedules use UTC and skip a run if the previous process is still running.

| Job                 | Start command                     | Production schedule                         |
| ------------------- | --------------------------------- | ------------------------------------------- |
| Waitlist emails     | `pnpm worker:waitlist-emails`     | `0 9 * * *` (daily at 09:00 UTC) at cutover |
| Order notifications | `pnpm worker:order-notifications` | Unscheduled pending approval                |
| Reconciliation      | `pnpm worker:reconcile-orders`    | Unscheduled pending approval                |

For the waitlist service, set `PUBLIC_SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `RESEND_API_KEY` and `RESEND_EMAIL_FROM`. Before deploying this revision to the old host, verify a one-shot run against staging data and a test mailbox, including process exit. At the approved handoff, disable the old waitlist trigger and enable the Railway schedule before its next due time. Verify the first scheduled run and queue progress. If rolling back, disable the Railway job before restoring the old trigger.

Choose checkout job frequencies against expected order volume and the retry window. Each order queues two notifications, each run processes up to five, and ambiguous deliveries stop retrying after 23 hours. Reconciliation is also capped at five orders per run. Monitor failed and skipped runs and queue age.

## Reconciliation operations

The `20261201100000_reconcile_checkout_orders.sql` migration is applied locally only. For manual HTTP execution, `GET /api/cron/reconcile-orders` requires `Authorization: Bearer <CRON_SECRET>` and returns aggregate counts. Pass the header securely rather than putting the secret in shell history or logs.

Each execution claims at most five orders older than two minutes. Claims expire after five minutes if a worker stops; orders still open or experiencing a temporary provider/database failure are eligible again after five minutes. Missing sessions and inconsistencies are flagged for manual review and delayed for an hour. Review authorized database records where `reconciliation_issue IS NOT NULL` or `status = 'pending_refund'`; do not log customer details.

For `missing_session`, check Stripe test or live mode as appropriate and locate the matching session and event using the order reference and metadata. A missing database session ID is not proof that Stripe never created one. If a valid Stripe event exists, retry its delivery through Stripe; otherwise investigate the ambiguous creation before taking any action. Never manually release a reservation or delete an order while a payment or usable session may exist. For `pending_refund`, investigate and perform any refund through a separately verified, idempotent procedure; automatic refunds are not implemented.

To run the local reconciliation integration test, use `RUN_LOCAL_RECONCILIATION_INTEGRATION=1 node --env-file=.env.development.local node_modules/vitest/vitest.mjs run tests/integration/checkout-reconciliation.test.ts`. It uses local PostgreSQL and simulated Stripe responses, with isolated synthetic fixtures; it does not contact Stripe.

## Order notification operations

The `20261201110000_order_notification_outbox.sql` migration is applied locally only; it does not backfill previously paid orders. Each new paid order queues a customer confirmation and an internal notification. Only the optional `GET /api/cron/order-notifications` endpoint requires `CRON_SECRET`. Configure `RESEND_API_KEY`, `RESEND_EMAIL_FROM` (verified sender), and `ORDER_NOTIFICATION_EMAIL` (internal recipient) for the relevant environment before running the worker. The reply-to address is `info@maayan.shop`.

Resend idempotency keys expire after 24 hours. An ambiguous attempt is retried using the stored payload and same key only within 23 hours of the first attempt; older attempts become `needs_review`. Check the provider's email activity and investigate before any manual resend or reset. `sent` and `confirmation_email_sent_at` mean Resend **accepted** the request, not that it was delivered to the recipient. No automated delivery-status webhook is implemented.

The queue contains order and address snapshots while messages are pending or need review. Those copies are cleared when the provider accepts the email; unresolved records retain them and require an approved retention and review procedure. RLS and grants restrict access to the service role. Never log email payloads or customer data.

Run the local integration test with `RUN_LOCAL_ORDER_EMAIL_INTEGRATION=1 node --env-file=.env.development.local node_modules/vitest/vitest.mjs run tests/integration/order-notifications.test.ts`. It uses local PostgreSQL and a mocked Resend sender; it does not send an email.

## Purchase retries and support

There is no browser-side retry or recovery feature, no recovery page or API, and no recovery email. If a customer has a problem, every checkout error shows info@maayan.shop; handle it by hand.

Server-side idempotency remains in place: the same attempt id with the same details returns the same order and Stripe session (and reuses the stored shipping amount), while different details are rejected with `CHECKOUT_ATTEMPT_MISMATCH`. The form starts a new attempt after that error and after `CHECKOUT_ATTEMPT_INACTIVE`.

Known consequences:

- Leaving Stripe and returning to `/checkout` starts a new attempt and a new order. If the earlier order still reserves a discount code, the code is rejected until that reservation expires (about 30 minutes).
- The earlier Stripe session stays open until it expires. Check Stripe before refunding or cancelling anything for a customer who reports a duplicate.
- If the response to the first submit is lost, repeating it on the same page reuses the order; reloading the page does not.
- A customer who paid but never reached the success page can simply buy again; nothing in the browser blocks them.

Removed: `POST /api/checkout/recover`, the `/api/checkout/recovery-email` endpoints, `GET /api/cron/cleanup-checkout-recovery`, the `/checkout/recover` page and their services and tests. Migration `20261201170000_drop_checkout_recovery.sql` drops the recovery tables and functions created by `20261201120000_checkout_email_recovery.sql` and `20261201130000_cleanup_checkout_recovery.sql`; apply it only after the release that removes the code, because the previous release still calls `get_checkout_recovery_grant`. `CHECKOUT_RECOVERY_SECRET` and `CHECKOUT_RECOVERY_EMAIL_ENABLED` are no longer read. The privacy policy (section 10) was updated to match; the owner's legal review is still pending.

## Stripe test-mode session verification

`RUN_REAL_STRIPE_TEST_SESSION=1 node --env-file=.env.development.local node_modules/vitest/vitest.mjs run tests/integration/stripe-test-session.test.ts` contacts Stripe and creates a test-mode session. It refuses to run unless the key is `sk_test_`, `APP_URL` is local and no enabled test webhook endpoint subscribes to Checkout events. It uses a unique synthetic order reference, performs no payment or email, and expires only its own verified test session. Stripe retains the test object and events. If creation fails after the remote session was created but before its ID was saved, investigate the printed fixture order reference rather than expiring unrelated sessions.

After `pnpm build`, `RUN_REAL_STRIPE_WEBHOOK_TEST=1 node --env-file=.env.development.local node_modules/vitest/vitest.mjs run tests/integration/stripe-test-webhook.test.ts` connects Stripe CLI to the test account and local Supabase. It refuses non-test Stripe keys, non-local Supabase, or enabled configured test Checkout webhooks. A local proxy forwards only events for its own synthetic orders. The CLI creates a test-mode payment with a reserved `example.test` email; another session is expired without payment. Resend is disabled, no real money is charged, and successful local fixtures are removed. Stripe retains its test products, prices, sessions, payments and events. If the run fails after a trigger, local fixtures are intentionally preserved and their identifiers printed for investigation. This is not a full storefront checkout E2E.

After `pnpm build`, `RUN_REAL_CHECKOUT_E2E=1 node --env-file=.env.development.local scripts/test-stripe-checkout-e2e.mjs` attempts the storefront browser-to-Stripe test. It refuses non-test Stripe keys, non-local Supabase and configured test Checkout webhooks; a proxy forwards only its fixture's signed event. A preloaded test fixture simulates Sendcloud and Redis, Resend is disabled and the customer address uses `example.test`. Stripe test objects remain in the test account. The runner must exit successfully and confirm local fixture cleanup; if a payment's state is uncertain, it preserves the local order for investigation. The run on 1 December passed and removed its local fixture but required manual termination of an orphaned Stripe listener before the process exited.
