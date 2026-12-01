BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path TO public, extensions;
SELECT plan(34);

CREATE TEMP TABLE webhook_fixture AS
SELECT gen_random_uuid() AS product_id,
       gen_random_uuid()::text AS run_id;

CREATE FUNCTION pg_temp.webhook_id(p_prefix text) RETURNS text
LANGUAGE sql STABLE AS $$ SELECT p_prefix || '_' || run_id FROM webhook_fixture $$;

INSERT INTO public.products (id, slug, name, short_description, description, price_cents, stock, active)
SELECT product_id, 'webhook-' || run_id, 'Test Bible', 'Test', 'Test', 3300, 10, true
FROM webhook_fixture;

INSERT INTO public.waitlist (user_email, user_name, user_last_name, privacy_accepted_at, discount_code, discount_code_expires_at)
SELECT 'webhook-' || run_id || '@example.com', 'Test', 'Customer', now(), 'WEBHOOK-' || run_id, now() + interval '1 day'
FROM webhook_fixture;

INSERT INTO public.waitlist (user_email, user_name, user_last_name, privacy_accepted_at, discount_code, discount_code_expires_at)
SELECT 'webhook-expiry-' || run_id || '@example.com', 'Test', 'Customer', now(), 'WEBHOOK-EXPIRY-' || run_id, now() + interval '1 day'
FROM webhook_fixture;

CREATE TEMP TABLE webhook_orders (label text PRIMARY KEY, result jsonb, session_id text);

INSERT INTO webhook_orders
SELECT label, public.create_idempotent_checkout_order(
    f.product_id, quantity,
    encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'hex'),
    472, gen_random_uuid(), repeat('a', 64),
    '{"firstName":"Test","lastName":"Customer","email":"test@example.com","phone":"+34600000000"}'::jsonb,
    '{"addressLine1":"Test 1","city":"Madrid","province":"Madrid","postalCode":"28001","country":"ES"}'::jsonb,
    CASE WHEN label = 'discount' THEN 'WEBHOOK-' || f.run_id
         WHEN label = 'expiry-discount' THEN 'WEBHOOK-EXPIRY-' || f.run_id ELSE NULL END
), 'cs_test_' || gen_random_uuid()::text
FROM webhook_fixture f CROSS JOIN (VALUES ('discount', 2), ('expiry', 1), ('recovery', 1), ('expiry-discount', 1)) AS v(label, quantity);

SELECT public.attach_checkout_session((result->>'order_id')::uuid, session_id, (result->>'stripe_session_expires_at')::timestamptz)
FROM webhook_orders WHERE label IN ('discount', 'expiry', 'expiry-discount');

SELECT ok(NOT has_function_privilege('anon', 'public.process_stripe_checkout_event(text,text,uuid,text,integer,text,text,text)', 'EXECUTE'), 'Anonymous role cannot process events');
SELECT ok(has_function_privilege('service_role', 'public.process_stripe_checkout_event(text,text,uuid,text,integer,text,text,text)', 'EXECUTE'), 'Service role can process events');

SELECT public.register_stripe_event_attempt(pg_temp.webhook_id('evt_test_paid'), 'checkout.session.completed');
SELECT public.register_stripe_event_attempt(pg_temp.webhook_id('evt_test_paid'), 'checkout.session.completed');
SELECT is((SELECT attempts FROM public.stripe_events WHERE id = pg_temp.webhook_id('evt_test_paid')), 2, 'Delivery attempts are counted');

SELECT throws_ok($$ SELECT public.process_stripe_checkout_event(pg_temp.webhook_id('evt_test_paid'), 'checkout.session.completed', (result->>'order_id')::uuid, session_id, 1, 'eur', 'paid', pg_temp.webhook_id('pi_test_paid')) FROM webhook_orders WHERE label = 'discount' $$,
    'P0001', 'Stripe amount or currency mismatch', 'Incorrect amount is rejected');
SELECT is((SELECT processed_at IS NULL FROM public.stripe_events WHERE id = pg_temp.webhook_id('evt_test_paid')), true, 'Failed event remains retryable');
SELECT is((SELECT stock FROM public.products WHERE id = (SELECT product_id FROM webhook_fixture)), 10, 'Failed event does not change stock');
SELECT public.record_stripe_event_failure(pg_temp.webhook_id('evt_test_paid'));
SELECT is((SELECT processing_error FROM public.stripe_events WHERE id = pg_temp.webhook_id('evt_test_paid')), 'processing_failed', 'Failure is recorded without payload');

SELECT is((SELECT public.process_stripe_checkout_event(pg_temp.webhook_id('evt_test_paid'), 'checkout.session.completed', (result->>'order_id')::uuid, session_id, (result->>'total_cents')::integer, 'eur', 'paid', pg_temp.webhook_id('pi_test_paid')) FROM webhook_orders WHERE label = 'discount'), 'paid', 'Paid event completes order');
SELECT ok((SELECT processed_at IS NOT NULL AND processing_error IS NULL FROM public.stripe_events WHERE id = pg_temp.webhook_id('evt_test_paid')), 'Successful event is marked processed and clears failure');
SELECT is((SELECT stock FROM public.products WHERE id = (SELECT product_id FROM webhook_fixture)), 8, 'Two purchased units are deducted');
SELECT ok((SELECT discount_code_used_at IS NOT NULL AND discount_code_reserved_order_id IS NULL FROM public.waitlist WHERE discount_code = 'WEBHOOK-' || (SELECT run_id FROM webhook_fixture)), 'Discount is consumed');
SELECT is((SELECT status FROM public.stock_reservations WHERE order_id = (SELECT (result->>'order_id')::uuid FROM webhook_orders WHERE label = 'discount')), 'consumed', 'Stock reservation is consumed');
SELECT ok((SELECT stripe_payment_intent_id = pg_temp.webhook_id('pi_test_paid') AND paid_at IS NOT NULL FROM public.orders WHERE id = (SELECT (result->>'order_id')::uuid FROM webhook_orders WHERE label = 'discount')), 'Payment intent and payment time are persisted');

SELECT public.register_stripe_event_attempt(pg_temp.webhook_id('evt_test_paid'), 'checkout.session.completed');
SELECT is((SELECT public.process_stripe_checkout_event(pg_temp.webhook_id('evt_test_paid'), 'checkout.session.completed', (result->>'order_id')::uuid, session_id, (result->>'total_cents')::integer, 'eur', 'paid', pg_temp.webhook_id('pi_test_paid')) FROM webhook_orders WHERE label = 'discount'), 'already_processed', 'Duplicate event is idempotent');
SELECT is((SELECT attempts FROM public.stripe_events WHERE id = pg_temp.webhook_id('evt_test_paid')), 3, 'Duplicate delivery is counted');
SELECT public.register_stripe_event_attempt(pg_temp.webhook_id('evt_test_paid_again'), 'checkout.session.completed');
SELECT is((SELECT public.process_stripe_checkout_event(pg_temp.webhook_id('evt_test_paid_again'), 'checkout.session.completed', (result->>'order_id')::uuid, session_id, (result->>'total_cents')::integer, 'eur', 'paid', pg_temp.webhook_id('pi_test_paid')) FROM webhook_orders WHERE label = 'discount'), 'paid', 'Another paid event for the same order is idempotent');
SELECT is((SELECT stock FROM public.products WHERE id = (SELECT product_id FROM webhook_fixture)), 8, 'Duplicate events do not deduct stock again');

SELECT public.register_stripe_event_attempt(pg_temp.webhook_id('evt_test_expired'), 'checkout.session.expired');
SELECT is((SELECT public.process_stripe_checkout_event(pg_temp.webhook_id('evt_test_expired'), 'checkout.session.expired', (result->>'order_id')::uuid, session_id, (result->>'total_cents')::integer, 'eur', 'expired', NULL) FROM webhook_orders WHERE label = 'expiry'), 'cancelled', 'Expired session cancels the order');
SELECT is((SELECT status FROM public.stock_reservations WHERE order_id = (SELECT (result->>'order_id')::uuid FROM webhook_orders WHERE label = 'expiry')), 'released', 'Expired reservation is released');
SELECT public.register_stripe_event_attempt(pg_temp.webhook_id('evt_test_late_payment'), 'checkout.session.completed');
SELECT is((SELECT public.process_stripe_checkout_event(pg_temp.webhook_id('evt_test_late_payment'), 'checkout.session.completed', (result->>'order_id')::uuid, session_id, (result->>'total_cents')::integer, 'eur', 'paid', pg_temp.webhook_id('pi_test_late')) FROM webhook_orders WHERE label = 'expiry'), 'pending_refund', 'Payment after cancellation requires refund');
SELECT ok((SELECT stripe_payment_intent_id = pg_temp.webhook_id('pi_test_late') AND paid_at IS NOT NULL FROM public.orders WHERE id = (SELECT (result->>'order_id')::uuid FROM webhook_orders WHERE label = 'expiry')), 'Late payment is recorded for investigation');
SELECT is((SELECT stock FROM public.products WHERE id = (SELECT product_id FROM webhook_fixture)), 8, 'Late payment does not consume stock');

SELECT public.register_stripe_event_attempt(pg_temp.webhook_id('evt_test_recovery'), 'checkout.session.completed');
SELECT is((SELECT public.process_stripe_checkout_event(pg_temp.webhook_id('evt_test_recovery'), 'checkout.session.completed', (result->>'order_id')::uuid, session_id, (result->>'total_cents')::integer, 'eur', 'paid', pg_temp.webhook_id('pi_test_recovery')) FROM webhook_orders WHERE label = 'recovery'), 'paid', 'Paid event recovers a missing session attachment');
SELECT ok((SELECT o.stripe_checkout_session_id = w.session_id FROM public.orders o JOIN webhook_orders w ON o.id = (w.result->>'order_id')::uuid WHERE w.label = 'recovery'), 'Recovered session is persisted');

SELECT public.register_stripe_event_attempt(pg_temp.webhook_id('evt_test_wrong_session'), 'checkout.session.completed');
SELECT throws_ok($$ SELECT public.process_stripe_checkout_event(pg_temp.webhook_id('evt_test_wrong_session'), 'checkout.session.completed', (result->>'order_id')::uuid, 'cs_wrong', (result->>'total_cents')::integer, 'eur', 'paid', pg_temp.webhook_id('pi_test_recovery')) FROM webhook_orders WHERE label = 'recovery' $$, 'P0001', 'Stripe session mismatch', 'Different session is rejected');
SELECT public.register_stripe_event_attempt(pg_temp.webhook_id('evt_test_wrong_currency'), 'checkout.session.completed');
SELECT throws_ok($$ SELECT public.process_stripe_checkout_event(pg_temp.webhook_id('evt_test_wrong_currency'), 'checkout.session.completed', (result->>'order_id')::uuid, session_id, (result->>'total_cents')::integer, 'usd', 'paid', pg_temp.webhook_id('pi_test_recovery')) FROM webhook_orders WHERE label = 'recovery' $$, 'P0001', 'Stripe amount or currency mismatch', 'Different currency is rejected');
SELECT public.register_stripe_event_attempt(pg_temp.webhook_id('evt_test_wrong_pi'), 'checkout.session.completed');
SELECT throws_ok($$ SELECT public.process_stripe_checkout_event(pg_temp.webhook_id('evt_test_wrong_pi'), 'checkout.session.completed', (result->>'order_id')::uuid, session_id, (result->>'total_cents')::integer, 'eur', 'paid', pg_temp.webhook_id('pi_other')) FROM webhook_orders WHERE label = 'recovery' $$, 'P0001', 'Stripe payment intent mismatch', 'Different PaymentIntent is rejected');
SELECT is((SELECT processed_at IS NULL FROM public.stripe_events WHERE id = pg_temp.webhook_id('evt_test_wrong_pi')), true, 'An inconsistent PaymentIntent remains unprocessed');

SELECT public.register_stripe_event_attempt(pg_temp.webhook_id('evt_test_expired_paid'), 'checkout.session.expired');
SELECT is((SELECT public.process_stripe_checkout_event(pg_temp.webhook_id('evt_test_expired_paid'), 'checkout.session.expired', (result->>'order_id')::uuid, session_id, (result->>'total_cents')::integer, 'eur', 'expired', NULL) FROM webhook_orders WHERE label = 'discount'), 'paid', 'An expired event cannot cancel a paid order');
SELECT is((SELECT status FROM public.orders WHERE id = (SELECT (result->>'order_id')::uuid FROM webhook_orders WHERE label = 'discount')), 'paid', 'Paid status survives an out-of-order expiration');

SELECT public.register_stripe_event_attempt(pg_temp.webhook_id('evt_test_discount_expired'), 'checkout.session.expired');
SELECT is((SELECT public.process_stripe_checkout_event(pg_temp.webhook_id('evt_test_discount_expired'), 'checkout.session.expired', (result->>'order_id')::uuid, session_id, (result->>'total_cents')::integer, 'eur', 'expired', NULL) FROM webhook_orders WHERE label = 'expiry-discount'), 'cancelled', 'Expired discounted order is cancelled');
SELECT ok((SELECT discount_code_reserved_order_id IS NULL AND discount_code_used_at IS NULL FROM public.waitlist WHERE discount_code = 'WEBHOOK-EXPIRY-' || (SELECT run_id FROM webhook_fixture)), 'Expiration releases the discount');
SELECT is((SELECT status FROM public.stock_reservations WHERE order_id = (SELECT (result->>'order_id')::uuid FROM webhook_orders WHERE label = 'expiry-discount')), 'released', 'Expiration releases discounted order stock');

SELECT public.register_stripe_event_attempt(pg_temp.webhook_id('evt_test_missing_order'), 'checkout.session.completed');
SELECT throws_ok($$ SELECT public.process_stripe_checkout_event(pg_temp.webhook_id('evt_test_missing_order'), 'checkout.session.completed', gen_random_uuid(), 'cs_unknown', 3772, 'eur', 'paid', 'pi_unknown') $$, 'P0001', 'Order not found', 'A nonexistent order is rejected');

SELECT * FROM finish();
ROLLBACK;
