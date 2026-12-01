BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path TO public, extensions;
SELECT plan(9);

CREATE TEMP TABLE dedication_fixture AS
SELECT gen_random_uuid() AS product_id, gen_random_uuid() AS run_id;

INSERT INTO public.products (id, slug, name, short_description, description, price_cents, stock, active)
SELECT product_id, 'dedication-' || run_id::text, 'Test Bible', 'Test', 'Test', 3300, 10, true
FROM dedication_fixture;

CREATE TEMP TABLE dedication_orders (label text PRIMARY KEY, result jsonb, session_id text);

INSERT INTO dedication_orders
SELECT v.label, public.create_idempotent_checkout_order(
    f.product_id, 1, encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'hex'),
    472, gen_random_uuid(), repeat('b', 64),
    '{"firstName":"Test","lastName":"Customer","email":"test@example.com","phone":"+34600000000"}'::jsonb,
    '{"addressLine1":"Test 1","city":"Madrid","province":"Madrid","postalCode":"28001","country":"ES"}'::jsonb,
    NULL,
    v.dedication
), 'local_fixture_' || gen_random_uuid()::text
FROM dedication_fixture f
CROSS JOIN (VALUES ('with', E'  Para Ana,\ncon cariño  '), ('without', NULL)) AS v(label, dedication);

UPDATE public.orders o SET stripe_checkout_session_id = d.session_id
FROM dedication_orders d WHERE o.id = (d.result->>'order_id')::uuid;

SELECT is(
    (SELECT o.dedication FROM public.orders o WHERE o.id = (SELECT (result->>'order_id')::uuid FROM dedication_orders WHERE label = 'with')),
    E'Para Ana,\ncon cariño',
    'A dedication is stored trimmed on the order'
);
SELECT is(
    (SELECT o.dedication FROM public.orders o WHERE o.id = (SELECT (result->>'order_id')::uuid FROM dedication_orders WHERE label = 'without')),
    NULL,
    'Orders without a dedication keep it empty'
);
SELECT is(
    (SELECT o.total_cents FROM public.orders o WHERE o.id = (SELECT (result->>'order_id')::uuid FROM dedication_orders WHERE label = 'with')),
    (SELECT o.total_cents FROM public.orders o WHERE o.id = (SELECT (result->>'order_id')::uuid FROM dedication_orders WHERE label = 'without')),
    'A dedication does not change the order total'
);

SELECT throws_ok(
    $$SELECT public.create_idempotent_checkout_order(
        (SELECT product_id FROM dedication_fixture), 1, repeat('c', 64), 472, gen_random_uuid(), repeat('b', 64),
        '{"firstName":"Test","lastName":"Customer","email":"test@example.com","phone":"+34600000000"}'::jsonb,
        '{"addressLine1":"Test 1","city":"Madrid","province":"Madrid","postalCode":"28001","country":"ES"}'::jsonb,
        NULL, '   ')$$,
    'P0001', 'Invalid dedication', 'A blank dedication is rejected'
);
SELECT throws_ok(
    $$SELECT public.create_idempotent_checkout_order(
        (SELECT product_id FROM dedication_fixture), 1, repeat('c', 64), 472, gen_random_uuid(), repeat('b', 64),
        '{"firstName":"Test","lastName":"Customer","email":"test@example.com","phone":"+34600000000"}'::jsonb,
        '{"addressLine1":"Test 1","city":"Madrid","province":"Madrid","postalCode":"28001","country":"ES"}'::jsonb,
        NULL, repeat('x', 301))$$,
    'P0001', 'Invalid dedication', 'A dedication over 300 characters is rejected'
);
SELECT throws_ok(
    $$UPDATE public.orders SET dedication = repeat('x', 301)
      WHERE id = (SELECT (result->>'order_id')::uuid FROM dedication_orders WHERE label = 'without')$$,
    '23514', NULL, 'The table rejects an over-long dedication'
);

SELECT ok(
    has_function_privilege('service_role', 'public.create_idempotent_checkout_order(uuid,integer,text,integer,uuid,text,jsonb,jsonb,text,text)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.create_idempotent_checkout_order(uuid,integer,text,integer,uuid,text,jsonb,jsonb,text,text)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.create_idempotent_checkout_order(uuid,integer,text,integer,uuid,text,jsonb,jsonb,text,text)', 'EXECUTE'),
    'Only the service role can create checkout orders'
);

SELECT public.apply_verified_stripe_checkout(
    (d.result->>'order_id')::uuid, d.session_id, (d.result->>'total_cents')::integer, 'eur',
    'paid', 'pi_dedication_' || (SELECT run_id::text FROM dedication_fixture)
) FROM dedication_orders d WHERE d.label = 'with';

SELECT is(
    (SELECT snapshot->>'dedication' FROM public.order_notification_outbox
     WHERE order_id = (SELECT (result->>'order_id')::uuid FROM dedication_orders WHERE label = 'with')
       AND kind = 'internal_notification'),
    E'Para Ana,\ncon cariño',
    'The internal notification snapshot carries the dedication'
);

SELECT is(
    (SELECT count(*) FROM pg_proc p WHERE p.proname = 'create_idempotent_checkout_order' AND p.pronargs = 9),
    0::bigint,
    'The previous overload is gone so named RPC calls are unambiguous'
);

SELECT * FROM finish();
ROLLBACK;
