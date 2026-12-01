BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path TO public, extensions;
SELECT plan(24);

-- Fail safely rather than accidentally claiming a preexisting local order.
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM public.orders WHERE status IN ('pending_payment', 'payment_failed') AND reconciliation_after < '1901-01-01'::timestamptz) THEN
        RAISE EXCEPTION 'Unexpected reconciliation fixture priority';
    END IF;
END $$;

CREATE TEMP TABLE reconciliation_fixture AS
SELECT gen_random_uuid() AS product_id, gen_random_uuid() AS run_id,
       gen_random_uuid() AS token_a, gen_random_uuid() AS token_b,
       gen_random_uuid() AS token_c, gen_random_uuid() AS token_d;

INSERT INTO public.products (id, slug, name, short_description, description, price_cents, stock, active)
SELECT product_id, 'reconcile-' || run_id::text, 'Test Bible', 'Test', 'Test', 3300, 5, true FROM reconciliation_fixture;

CREATE TEMP TABLE reconciliation_orders (label text PRIMARY KEY, result jsonb, session_id text);
INSERT INTO reconciliation_orders
SELECT label, public.create_checkout_order(
    product_id, 1, encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'hex'), 472, NULL
), CASE WHEN label = 'missing' THEN NULL ELSE 'local_fixture_' || gen_random_uuid()::text END
FROM reconciliation_fixture CROSS JOIN (VALUES ('paid'), ('expired'), ('missing')) AS v(label);

UPDATE public.orders o SET
    created_at = now() - interval '1 hour',
    reconciliation_after = CASE w.label WHEN 'paid' THEN '1900-01-01'::timestamptz WHEN 'expired' THEN '1900-01-02'::timestamptz ELSE '1900-01-03'::timestamptz END,
    stripe_checkout_session_id = w.session_id
FROM reconciliation_orders w WHERE o.id = (w.result->>'order_id')::uuid;

SELECT ok(NOT has_function_privilege('anon', 'public.claim_checkout_reconciliation(uuid,integer)', 'EXECUTE'), 'Anonymous role cannot claim orders');
SELECT ok(NOT has_function_privilege('authenticated', 'public.apply_verified_stripe_checkout(uuid,text,integer,text,text,text)', 'EXECUTE'), 'Authenticated users cannot apply payment transitions');
SELECT ok(has_function_privilege('service_role', 'public.claim_checkout_reconciliation(uuid,integer)', 'EXECUTE'), 'Service role may claim orders');

CREATE TEMP TABLE first_claim AS SELECT * FROM public.claim_checkout_reconciliation((SELECT token_a FROM reconciliation_fixture), 1);
CREATE TEMP TABLE second_claim AS SELECT * FROM public.claim_checkout_reconciliation((SELECT token_b FROM reconciliation_fixture), 1);
CREATE TEMP TABLE third_claim AS SELECT * FROM public.claim_checkout_reconciliation((SELECT token_c FROM reconciliation_fixture), 1);
SELECT is((SELECT order_id FROM first_claim), (SELECT (result->>'order_id')::uuid FROM reconciliation_orders WHERE label = 'paid'), 'First worker claims the oldest fixture');
SELECT is((SELECT order_id FROM second_claim), (SELECT (result->>'order_id')::uuid FROM reconciliation_orders WHERE label = 'expired'), 'Second worker claims a different order');
SELECT is((SELECT order_id FROM third_claim), (SELECT (result->>'order_id')::uuid FROM reconciliation_orders WHERE label = 'missing'), 'Third worker claims the missing-session order');
SELECT ok((SELECT session_id IS NULL FROM third_claim), 'Claim exposes a missing session without customer data');
SELECT is(public.finish_checkout_reconciliation((SELECT order_id FROM first_claim), (SELECT token_b FROM reconciliation_fixture), 'session_open'), false, 'Another worker cannot finish the claim');

UPDATE public.orders SET reconciliation_claim_until = now() - interval '1 second'
WHERE id = (SELECT order_id FROM first_claim);
CREATE TEMP TABLE reclaimed AS SELECT * FROM public.claim_checkout_reconciliation((SELECT token_d FROM reconciliation_fixture), 1);
SELECT is((SELECT order_id FROM reclaimed), (SELECT order_id FROM first_claim), 'An expired lease can be reclaimed');
SELECT is(public.finish_checkout_reconciliation((SELECT order_id FROM first_claim), (SELECT token_a FROM reconciliation_fixture), 'resolved'), false, 'An old claim token cannot finish a reclaimed order');

SELECT throws_ok($$ SELECT public.apply_verified_stripe_checkout((result->>'order_id')::uuid, session_id, 1, 'eur', 'paid', 'pi_bad') FROM reconciliation_orders WHERE label = 'paid' $$, 'P0001', 'Stripe amount or currency mismatch', 'An amount mismatch is rejected');
SELECT is((SELECT stock FROM public.products WHERE id = (SELECT product_id FROM reconciliation_fixture)), 5, 'An amount mismatch does not consume stock');
SELECT is((SELECT public.apply_verified_stripe_checkout((result->>'order_id')::uuid, session_id, 3772, 'eur', 'paid', 'pi_local_' || (SELECT run_id::text FROM reconciliation_fixture)) FROM reconciliation_orders WHERE label = 'paid'), 'paid', 'A verified payment is applied');
SELECT is((SELECT stock FROM public.products WHERE id = (SELECT product_id FROM reconciliation_fixture)), 4, 'A verified payment consumes stock once');
SELECT ok(public.finish_checkout_reconciliation((SELECT order_id FROM reclaimed), (SELECT token_d FROM reconciliation_fixture), 'resolved'), 'The current lease owner finishes the claim');

SELECT public.register_stripe_event_attempt('evt_reconcile_' || (SELECT run_id::text FROM reconciliation_fixture), 'checkout.session.completed');
SELECT is((SELECT public.process_stripe_checkout_event('evt_reconcile_' || (SELECT run_id::text FROM reconciliation_fixture), 'checkout.session.completed', (result->>'order_id')::uuid, session_id, 3772, 'eur', 'paid', 'pi_local_' || (SELECT run_id::text FROM reconciliation_fixture)) FROM reconciliation_orders WHERE label = 'paid'), 'paid', 'A webhook after reconciliation is idempotent');
SELECT is((SELECT stock FROM public.products WHERE id = (SELECT product_id FROM reconciliation_fixture)), 4, 'Webhook after reconciliation does not consume stock twice');
SELECT is((SELECT public.apply_verified_stripe_checkout((result->>'order_id')::uuid, session_id, 3772, 'eur', 'expired', NULL) FROM reconciliation_orders WHERE label = 'expired'), 'cancelled', 'Verified expiration cancels the order');
SELECT is((SELECT status FROM public.stock_reservations WHERE order_id = (SELECT order_id FROM second_claim)), 'released', 'Verified expiration releases the reservation');
SELECT ok(public.finish_checkout_reconciliation((SELECT order_id FROM second_claim), (SELECT token_b FROM reconciliation_fixture), 'resolved'), 'Expired order claim is finished');
SELECT ok(public.finish_checkout_reconciliation((SELECT order_id FROM third_claim), (SELECT token_c FROM reconciliation_fixture), 'missing_session'), 'Missing session is flagged for review');
SELECT is((SELECT reconciliation_issue FROM public.orders WHERE id = (SELECT order_id FROM third_claim)), 'missing_session', 'Missing-session issue is persisted');
SELECT is((SELECT status FROM public.stock_reservations WHERE order_id = (SELECT order_id FROM third_claim)), 'active', 'Missing session keeps its reservation');
SELECT ok((SELECT reconciliation_after > now() + interval '59 minutes' FROM public.orders WHERE id = (SELECT order_id FROM third_claim)), 'Unresolved order receives backoff');

SELECT * FROM finish();
ROLLBACK;
