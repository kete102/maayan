# Launch operations: manual fulfillment and incidents

This is a draft procedure for the business owner to validate before sales, not evidence that production, Stripe notifications, or Sendcloud are configured. Never expose customer details, tokens, or API keys in logs or public channels.

## Environment setup

Use [`.env.example`](../.env.example) as the checklist. For a new local setup, copy it to `.env.development.local`; if that file already exists, compare the variable names and add only the missing entries.

Within each environment, point `NEXT_PUBLIC_SUPABASE_URL` (storefront) and `PUBLIC_SUPABASE_URL` (server and workers) at the same Supabase project or branch. Use its matching publishable and secret keys, and keep `SUPABASE_SECRET_KEY` server-side. Preview can use a separate staging project or persistent branch; local integration tests require both URLs to point to the local Supabase stack.

- **Local development:** Keep `APP_ENV=development` and `APP_URL=http://localhost:3000`. Start local Supabase with `pnpm exec supabase start`, fill in the three `NEXT_PUBLIC_*` settings using local Supabase and Stripe test credentials, then run `pnpm dev`. Add server credentials from the matching sections of the template for the features you exercise.
- **Build and deployment:** `pnpm build` does not load `.env.development.local`. Set `APP_ENV` and all three `NEXT_PUBLIC_*` variables in the build environment. Next.js embeds the public values in the browser bundle, so rebuild when they change. Provide `APP_ENV`, the storefront's actual `APP_URL`, and the required server secrets in the target service's environment.
- **Preview and production:** Set `APP_ENV` explicitly to `preview` or `production`. Both enforce rate limiting and need the Upstash REST URL, token, and `RATE_LIMIT_HASH_SECRET`. Development skips this check. `APP_ENV` does not open or close sales; the launch date controls that.
- **Railway web service:** Use Node 24, `pnpm build` and `pnpm start`, without a cron schedule. Test a shipping quote through the public preview domain without supplying an IP header: waitlist, shipping and checkout rely on the edge setting `X-Real-IP` and return `503 IP_UNAVAILABLE` when it is missing or invalid.
- **Railway workers:** Use separate one-shot services. See [worker scheduling readiness](checkout-launch-status.md#worker-scheduling-readiness) for commands, schedules and the cutover procedure. Direct commands do not use `CRON_SECRET`. Only set it on the web service if you need bearer-authenticated manual calls to `/api/cron/*`; leaving it empty disables those HTTP calls.

## Before opening sales

- Confirm the deployment contains the approved images before updating the production product's `image_paths`. Verify the page and cart after the update. Do not change production without approval.
- In Stripe, verify public business and customer support details. Check personal notification preferences for successful payments and validate that the owner receives them. Stripe's receipt is a payment receipt, not necessarily an invoice or the store's promised order confirmation. Confirm the invoice and confirmation process with an adviser.
- Stripe's automatic receipts only go out for live payments; a test payment requires a manually sent test receipt. Test email delivery without making a real payment. The order email worker is not scheduled, and enabling it later may send duplicate communications.
- Reconciliation and cleanup workers are not scheduled. Establish who checks payments, webhook failures, orders requiring review and reservations, how frequently, and how to intervene before accepting orders.
- Verify access to Stripe, the production Supabase dashboard, Sendcloud and customer support email with appropriate permissions.

## Each paid order

1. Use the Stripe payment notification or dashboard to find the payment; match its order reference and amount to the corresponding order in Supabase. A Stripe payment alone is not proof that the reservation was consumed or that the order can be fulfilled.
2. Verify the order is `paid` and the stock reservation is consumed. If the order is pending, missing, `pending_refund`, or details disagree, do not ship; investigate webhook delivery and reconciliation before taking action.
3. Use the verified order's customer, address, product and quantity to create the shipment in Sendcloud, purchase the label and track delivery. The current integration only fetches shipping quotes; it does not create shipments automatically.
4. Keep a private record linking the order to the Sendcloud shipment and communicate tracking to the customer through an approved method. Do not manually change database order status without a verified procedure: no shipping-status workflow is documented here.
5. Issue and retain the appropriate invoice and order confirmation using the legally reviewed process; do not assume Stripe's receipt satisfies those requirements.

## Refunds and incidents

- Confirm the reason, payment, amount, shipping costs and customer rights before issuing a refund in Stripe. Follow the applicable returns policy and tax/invoicing process.
- A manual Stripe refund does not by itself prove the local order, stock, reservations or notifications were updated. Investigate and reconcile the records using an approved procedure; do not edit stock or order statuses ad hoc.
- For delayed webhooks, unknown sessions, failed emails or `pending_refund` orders, preserve records and payment references, investigate the Stripe and Supabase states and contact the customer where appropriate. Never assume a reservation can be released without verifying the payment state.
