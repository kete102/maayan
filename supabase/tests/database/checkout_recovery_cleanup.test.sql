BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path TO public, extensions;
SELECT plan(23);

-- Keep unrelated existing data intact; all test changes are rolled back.
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM public.checkout_recovery_links WHERE expires_at < '1901-01-01'::timestamptz)
       OR EXISTS (SELECT 1 FROM public.checkout_recovery_grants WHERE expires_at < '1901-01-01'::timestamptz)
       OR EXISTS (SELECT 1 FROM public.checkout_recovery_email_limits WHERE window_started_at < '1901-01-01'::timestamptz)
    THEN RAISE EXCEPTION 'Unexpected recovery cleanup fixture priority'; END IF;
END $$;

CREATE TEMP TABLE cleanup_fixture AS
SELECT gen_random_uuid() AS product_id, gen_random_uuid() AS run_id,
       encode(extensions.digest(gen_random_uuid()::text, 'sha256'), 'hex') AS expired_a,
       encode(extensions.digest(gen_random_uuid()::text, 'sha256'), 'hex') AS expired_b,
       encode(extensions.digest(gen_random_uuid()::text, 'sha256'), 'hex') AS active;

INSERT INTO public.products (id, slug, name, short_description, description, price_cents, stock, active)
SELECT product_id, 'cleanup-' || run_id::text, 'Test Bible', 'Test', 'Test', 3300, 1, true FROM cleanup_fixture;
CREATE TEMP TABLE cleanup_order AS
SELECT (public.create_checkout_order(product_id, 1, active, 472, NULL)->>'order_id')::uuid AS id FROM cleanup_fixture;

INSERT INTO public.checkout_recovery_links (token_hash, order_id, recipient_hash, expires_at)
SELECT token_hash, (SELECT id FROM cleanup_order), repeat('a', 64), expiry
FROM cleanup_fixture CROSS JOIN LATERAL (VALUES
    (expired_a, '1900-01-01'::timestamptz),
    (expired_b, '1900-01-02'::timestamptz),
    (active, now() + interval '10 minutes')
) AS v(token_hash, expiry);
INSERT INTO public.checkout_recovery_grants (order_id, browser_hash, expires_at)
SELECT (SELECT id FROM cleanup_order), browser_hash, expiry
FROM cleanup_fixture CROSS JOIN LATERAL (VALUES
    (expired_a, '1900-01-01'::timestamptz),
    (expired_b, '1900-01-02'::timestamptz),
    (active, now() + interval '1 hour')
) AS v(browser_hash, expiry);
INSERT INTO public.checkout_recovery_email_limits (email_hash, window_started_at, request_count)
SELECT email_hash, started, 3
FROM cleanup_fixture CROSS JOIN LATERAL (VALUES
    (expired_a, '1900-01-01'::timestamptz),
    (expired_b, '1900-01-02'::timestamptz),
    (active, now() - interval '30 minutes')
) AS v(email_hash, started);

SELECT ok(NOT has_function_privilege('anon', 'public.cleanup_checkout_recovery(integer)', 'EXECUTE'), 'Anonymous role cannot run cleanup');
SELECT ok(NOT has_function_privilege('authenticated', 'public.cleanup_checkout_recovery(integer)', 'EXECUTE'), 'Authenticated users cannot run cleanup');
SELECT ok(has_function_privilege('service_role', 'public.cleanup_checkout_recovery(integer)', 'EXECUTE'), 'Service role may run cleanup');
SELECT throws_ok('SELECT public.cleanup_checkout_recovery(NULL)', 'P0001', 'Invalid recovery cleanup limit', 'Null limit is rejected');
SELECT throws_ok('SELECT public.cleanup_checkout_recovery(0)', 'P0001', 'Invalid recovery cleanup limit', 'Zero limit is rejected');
SELECT throws_ok('SELECT public.cleanup_checkout_recovery(501)', 'P0001', 'Invalid recovery cleanup limit', 'Excessive limit is rejected');
SELECT is(public.cleanup_checkout_recovery(1), '{"links":1,"grants":1,"rateLimits":1}'::jsonb, 'Each batch is bounded to one record per table');
SELECT is((SELECT count(*) FROM public.checkout_recovery_links WHERE token_hash = (SELECT expired_b FROM cleanup_fixture)), 1::bigint, 'Second expired link remains for next batch');
SELECT is((SELECT count(*) FROM public.checkout_recovery_grants WHERE browser_hash = (SELECT expired_b FROM cleanup_fixture)), 1::bigint, 'Second expired grant remains for next batch');
SELECT is((SELECT count(*) FROM public.checkout_recovery_email_limits WHERE email_hash = (SELECT expired_b FROM cleanup_fixture)), 1::bigint, 'Second expired rate limit remains for next batch');
SELECT is((SELECT count(*) FROM public.checkout_recovery_links WHERE token_hash = (SELECT active FROM cleanup_fixture)), 1::bigint, 'Unexpired link is retained');
SELECT is((SELECT count(*) FROM public.checkout_recovery_grants WHERE browser_hash = (SELECT active FROM cleanup_fixture)), 1::bigint, 'Unexpired grant is retained');
SELECT is((SELECT count(*) FROM public.checkout_recovery_email_limits WHERE email_hash = (SELECT active FROM cleanup_fixture)), 1::bigint, 'Active rate window is retained');
SELECT is((SELECT status FROM public.orders WHERE id = (SELECT id FROM cleanup_order)), 'pending_payment', 'Cleanup does not change order state');
SELECT is((SELECT status FROM public.stock_reservations WHERE order_id = (SELECT id FROM cleanup_order)), 'active', 'Cleanup does not release stock');
SELECT is((SELECT stock FROM public.products WHERE id = (SELECT product_id FROM cleanup_fixture)), 1, 'Cleanup does not change product stock');
SELECT is(public.cleanup_checkout_recovery(1), '{"links":1,"grants":1,"rateLimits":1}'::jsonb, 'Next batch removes remaining expired records');
SELECT is((SELECT count(*) FROM public.checkout_recovery_links WHERE token_hash IN (SELECT expired_a FROM cleanup_fixture UNION ALL SELECT expired_b FROM cleanup_fixture)), 0::bigint, 'Expired links are removed');
SELECT is((SELECT count(*) FROM public.checkout_recovery_grants WHERE browser_hash IN (SELECT expired_a FROM cleanup_fixture UNION ALL SELECT expired_b FROM cleanup_fixture)), 0::bigint, 'Expired grants are removed');
SELECT is((SELECT count(*) FROM public.checkout_recovery_email_limits WHERE email_hash IN (SELECT expired_a FROM cleanup_fixture UNION ALL SELECT expired_b FROM cleanup_fixture)), 0::bigint, 'Expired rate keys are removed');
SELECT is(public.claim_checkout_recovery_email((SELECT active FROM cleanup_fixture)), false, 'Active recipient rate limit still applies');
SELECT is(public.claim_checkout_recovery_email((SELECT expired_a FROM cleanup_fixture)), true, 'An expired recipient window can start again');
SELECT is((SELECT count(*) FROM public.checkout_recovery_links WHERE token_hash = (SELECT active FROM cleanup_fixture)), 1::bigint, 'Valid link remains usable after both batches');

SELECT * FROM finish();
ROLLBACK;
