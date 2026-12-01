BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path TO public, extensions;
SELECT plan(35);

DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM public.order_notification_outbox WHERE status = 'pending' AND next_attempt_at < '1901-01-01'::timestamptz) THEN
        RAISE EXCEPTION 'Unexpected notification fixture priority';
    END IF;
END $$;

CREATE TEMP TABLE notification_fixture AS
SELECT gen_random_uuid() AS product_id, gen_random_uuid() AS run_id,
       gen_random_uuid() AS token_a, gen_random_uuid() AS token_b, gen_random_uuid() AS token_c;

INSERT INTO public.products (id, slug, name, short_description, description, price_cents, stock, active)
SELECT product_id, 'notification-' || run_id::text, 'Test Bible', 'Test', 'Test', 3300, 5, true FROM notification_fixture;

CREATE TEMP TABLE notification_orders (label text PRIMARY KEY, result jsonb, session_id text);
INSERT INTO notification_orders
SELECT label, public.create_idempotent_checkout_order(
    product_id, 2, encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'hex'),
    472, gen_random_uuid(), repeat('b', 64),
    '{"firstName":"Test","lastName":"Customer","email":"test@example.com","phone":"+34600000000"}'::jsonb,
    '{"addressLine1":"Test 1","city":"Madrid","province":"Madrid","postalCode":"28001","country":"ES"}'::jsonb
), 'local_fixture_' || gen_random_uuid()::text
FROM notification_fixture CROSS JOIN (VALUES ('paid'), ('late')) AS v(label);

UPDATE public.orders o SET stripe_checkout_session_id = w.session_id
FROM notification_orders w WHERE o.id = (w.result->>'order_id')::uuid;

SELECT ok(NOT has_table_privilege('anon', 'public.order_notification_outbox', 'SELECT'), 'Anonymous role cannot read notification snapshots');
SELECT ok(NOT has_function_privilege('authenticated', 'public.claim_order_notifications(uuid,integer)', 'EXECUTE'), 'Authenticated users cannot claim notifications');
SELECT ok(has_function_privilege('service_role', 'public.claim_order_notifications(uuid,integer)', 'EXECUTE'), 'Service role may claim notifications');
SELECT is((SELECT count(*) FROM public.order_notification_outbox WHERE order_id = (SELECT (result->>'order_id')::uuid FROM notification_orders WHERE label = 'paid')), 0::bigint, 'Pending orders do not enqueue messages');
SELECT is((SELECT public.apply_verified_stripe_checkout((result->>'order_id')::uuid, session_id, (result->>'total_cents')::integer, 'eur', 'paid', 'pi_fixture_' || (SELECT run_id::text FROM notification_fixture)) FROM notification_orders WHERE label = 'paid'), 'paid', 'Order is paid');
SELECT is((SELECT count(*) FROM public.order_notification_outbox WHERE order_id = (SELECT (result->>'order_id')::uuid FROM notification_orders WHERE label = 'paid')), 2::bigint, 'Payment enqueues one customer and one internal message');
SELECT is((SELECT snapshot->>'customerEmail' FROM public.order_notification_outbox WHERE order_id = (SELECT (result->>'order_id')::uuid FROM notification_orders WHERE label = 'paid') AND kind = 'customer_confirmation'), 'test@example.com', 'Snapshot contains the customer email');
SELECT is((SELECT (snapshot->'items'->0->>'quantity')::integer FROM public.order_notification_outbox WHERE order_id = (SELECT (result->>'order_id')::uuid FROM notification_orders WHERE label = 'paid') AND kind = 'customer_confirmation'), 2, 'Snapshot contains purchased quantity');
SELECT is((SELECT public.apply_verified_stripe_checkout((result->>'order_id')::uuid, session_id, (result->>'total_cents')::integer, 'eur', 'paid', 'pi_fixture_' || (SELECT run_id::text FROM notification_fixture)) FROM notification_orders WHERE label = 'paid'), 'paid', 'A duplicate payment remains idempotent');
SELECT is((SELECT count(*) FROM public.order_notification_outbox WHERE order_id = (SELECT (result->>'order_id')::uuid FROM notification_orders WHERE label = 'paid')), 2::bigint, 'Duplicate payment does not enqueue duplicates');

UPDATE public.order_notification_outbox
SET next_attempt_at = CASE WHEN kind = 'customer_confirmation' THEN '1900-01-01'::timestamptz ELSE '1900-01-02'::timestamptz END
WHERE order_id = (SELECT (result->>'order_id')::uuid FROM notification_orders WHERE label = 'paid');

CREATE TEMP TABLE first_notification AS SELECT * FROM public.claim_order_notifications((SELECT token_a FROM notification_fixture), 1);
SELECT is((SELECT kind FROM first_notification), 'customer_confirmation', 'Customer confirmation is claimed');
SELECT is(public.prepare_order_notification((SELECT notification_id FROM first_notification), (SELECT token_a FROM notification_fixture), '{"html":"original"}'::jsonb), '{"html":"original"}'::jsonb, 'Provider payload is persisted');
SELECT is(public.prepare_order_notification((SELECT notification_id FROM first_notification), (SELECT token_a FROM notification_fixture), '{"html":"changed"}'::jsonb), '{"html":"original"}'::jsonb, 'Prepared payload is immutable across retries');
SELECT is(public.finish_order_notification((SELECT notification_id FROM first_notification), (SELECT token_b FROM notification_fixture), 'sent', 'provider-id'), false, 'Another worker cannot finish the claim');
SELECT is(public.finish_order_notification((SELECT notification_id FROM first_notification), (SELECT token_a FROM notification_fixture), 'sent', 'provider-id'), false, 'Cannot mark sent before a provider attempt');
SELECT is(public.start_order_notification_send((SELECT notification_id FROM first_notification), (SELECT token_a FROM notification_fixture)), '{"html":"original"}'::jsonb, 'First provider attempt returns the saved payload');
SELECT is((SELECT attempts FROM public.order_notification_outbox WHERE id = (SELECT notification_id FROM first_notification)), 1, 'Provider attempt is counted');
SELECT ok(public.finish_order_notification((SELECT notification_id FROM first_notification), (SELECT token_a FROM notification_fixture), 'retry'), 'Temporary provider failure remains retryable');
SELECT ok((SELECT first_send_at IS NOT NULL AND payload IS NOT NULL AND status = 'pending' FROM public.order_notification_outbox WHERE id = (SELECT notification_id FROM first_notification)), 'Retry preserves the first attempt and payload');

UPDATE public.order_notification_outbox SET next_attempt_at = '1900-01-01'::timestamptz WHERE id = (SELECT notification_id FROM first_notification);
CREATE TEMP TABLE second_notification AS SELECT * FROM public.claim_order_notifications((SELECT token_b FROM notification_fixture), 1);
SELECT is((SELECT notification_id FROM second_notification), (SELECT notification_id FROM first_notification), 'Retry reclaims the same notification');
SELECT is(public.start_order_notification_send((SELECT notification_id FROM second_notification), (SELECT token_b FROM notification_fixture)), '{"html":"original"}'::jsonb, 'Retry sends the same payload');
SELECT ok(public.finish_order_notification((SELECT notification_id FROM second_notification), (SELECT token_b FROM notification_fixture), 'sent', 'provider-id'), 'Provider acceptance is persisted');
SELECT ok((SELECT status = 'sent' AND snapshot IS NULL AND payload IS NULL AND attempts = 2 FROM public.order_notification_outbox WHERE id = (SELECT notification_id FROM first_notification)), 'Success clears duplicated personal data and records attempts');
SELECT ok((SELECT confirmation_email_sent_at IS NOT NULL FROM public.orders WHERE id = (SELECT (result->>'order_id')::uuid FROM notification_orders WHERE label = 'paid')), 'Customer confirmation timestamp is persisted');

CREATE TEMP TABLE internal_notification AS SELECT * FROM public.claim_order_notifications((SELECT token_c FROM notification_fixture), 1);
SELECT is((SELECT kind FROM internal_notification), 'internal_notification', 'Internal notification is a separate job');
UPDATE public.order_notification_outbox SET first_send_at = now() - interval '24 hours' WHERE id = (SELECT notification_id FROM internal_notification);
SELECT is(public.start_order_notification_send((SELECT notification_id FROM internal_notification), (SELECT token_c FROM notification_fixture)), NULL::jsonb, 'A stale attempt cannot be sent');
UPDATE public.order_notification_outbox SET claim_until = now() - interval '1 second', next_attempt_at = '1900-01-01'::timestamptz WHERE id = (SELECT notification_id FROM internal_notification);
CREATE TEMP TABLE stale_notification AS SELECT * FROM public.claim_order_notifications((SELECT token_a FROM notification_fixture), 1);
SELECT is((SELECT status FROM stale_notification), 'needs_review', 'Expired idempotency window requires manual review');
SELECT is((SELECT last_error FROM public.order_notification_outbox WHERE id = (SELECT notification_id FROM internal_notification)), 'idempotency_window_expired', 'Expired window is recorded without sensitive data');

SELECT public.release_reservation((result->>'order_id')::uuid) FROM notification_orders WHERE label = 'late';
SELECT is((SELECT public.apply_verified_stripe_checkout((result->>'order_id')::uuid, session_id, (result->>'total_cents')::integer, 'eur', 'paid', 'pi_late_' || (SELECT run_id::text FROM notification_fixture)) FROM notification_orders WHERE label = 'late'), 'pending_refund', 'Late payment is marked for refund');
SELECT is((SELECT count(*) FROM public.order_notification_outbox WHERE order_id = (SELECT (result->>'order_id')::uuid FROM notification_orders WHERE label = 'late')), 0::bigint, 'A pending-refund order does not enqueue purchase confirmations');

-- Simulate a process crash after Resend accepted the email but before the
-- success could be persisted. No provider is contacted by this test.
INSERT INTO notification_orders
SELECT 'crash', public.create_idempotent_checkout_order(
    product_id, 1, encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'hex'),
    472, gen_random_uuid(), repeat('c', 64),
    '{"firstName":"Test","lastName":"Customer","email":"test@example.com","phone":"+34600000000"}'::jsonb,
    '{"addressLine1":"Test 1","city":"Madrid","province":"Madrid","postalCode":"28001","country":"ES"}'::jsonb
), 'local_fixture_' || gen_random_uuid()::text FROM notification_fixture;
UPDATE public.orders o SET stripe_checkout_session_id = w.session_id
FROM notification_orders w WHERE w.label = 'crash' AND o.id = (w.result->>'order_id')::uuid;
SELECT public.apply_verified_stripe_checkout((result->>'order_id')::uuid, session_id, (result->>'total_cents')::integer, 'eur', 'paid', 'pi_crash_' || (SELECT run_id::text FROM notification_fixture)) FROM notification_orders WHERE label = 'crash';
UPDATE public.order_notification_outbox SET next_attempt_at = '1900-01-01'::timestamptz
WHERE order_id = (SELECT (result->>'order_id')::uuid FROM notification_orders WHERE label = 'crash');
CREATE TEMP TABLE crash_first AS SELECT * FROM public.claim_order_notifications((SELECT token_a FROM notification_fixture), 1);
SELECT is(public.prepare_order_notification((SELECT notification_id FROM crash_first), (SELECT token_a FROM notification_fixture), '{"html":"stable"}'::jsonb), '{"html":"stable"}'::jsonb, 'Crash test saves its provider payload');
SELECT is(public.start_order_notification_send((SELECT notification_id FROM crash_first), (SELECT token_a FROM notification_fixture)), '{"html":"stable"}'::jsonb, 'Crash test records an attempt before sending');
UPDATE public.order_notification_outbox SET claim_until = now() - interval '1 second', next_attempt_at = '1899-01-01'::timestamptz WHERE id = (SELECT notification_id FROM crash_first);
CREATE TEMP TABLE crash_retry AS SELECT * FROM public.claim_order_notifications((SELECT token_b FROM notification_fixture), 1);
SELECT is((SELECT notification_id FROM crash_retry), (SELECT notification_id FROM crash_first), 'A crashed worker lease is recovered');
SELECT is(public.start_order_notification_send((SELECT notification_id FROM crash_retry), (SELECT token_b FROM notification_fixture)), '{"html":"stable"}'::jsonb, 'Recovery reuses the exact saved payload');
SELECT ok(public.finish_order_notification((SELECT notification_id FROM crash_retry), (SELECT token_b FROM notification_fixture), 'sent', 'provider-crash-id'), 'Recovered provider acceptance is persisted');

SELECT * FROM finish();
ROLLBACK;
