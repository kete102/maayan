# Launch operations: manual fulfillment and incidents

This is a draft procedure for the business owner to validate before sales, not evidence that production, Stripe notifications, or Sendcloud are configured. Never expose customer details, tokens, or API keys in logs or public channels.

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
