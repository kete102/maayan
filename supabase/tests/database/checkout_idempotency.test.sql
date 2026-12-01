BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SET LOCAL search_path TO public, extensions;

SELECT plan(25);

-- =========================================================
-- Fixtures
-- =========================================================

INSERT INTO public.products (
    id,
    slug,
    name,
    short_description,
    description,
    price_cents,
    stock,
    active
)
VALUES (
    '00000000-0000-4000-8000-000000000001',
    'test-idempotency-product',
    'Test Bible',
    'Test product',
    'Product for idempotency testing',
    3300,
    30,
    true
);

CREATE TEMP TABLE checkout_fixture AS
SELECT
    '00000000-0000-4000-8000-000000000001'::uuid
        AS product_id,
    '00000000-0000-4000-8000-000000000010'::uuid
        AS attempt_id,
    repeat('a', 64) AS access_token_hash,
    repeat('b', 64) AS request_hash;

-- =========================================================
-- First checkout attempt
-- =========================================================

CREATE TEMP TABLE first_checkout AS
SELECT public.create_idempotent_checkout_order(
    product_id,
    2,
    access_token_hash,
    944,
    attempt_id,
    request_hash
) AS result
FROM checkout_fixture;

-- 1. First checkout is not reused
SELECT is(
    (SELECT (result->>'reused')::boolean FROM first_checkout),
    false,
    'First checkout should not be reused'
);

-- 2. Attempt ID is persisted
SELECT is(
    (
        SELECT checkout_attempt_id
        FROM public.orders
        WHERE id = (
            SELECT (result->>'order_id')::uuid
            FROM first_checkout
        )
    ),
    (SELECT attempt_id FROM checkout_fixture),
    'Checkout attempt ID should be persisted'
);

-- 3. Request hash is persisted
SELECT is(
    (
        SELECT checkout_request_hash
        FROM public.orders
        WHERE id = (
            SELECT (result->>'order_id')::uuid
            FROM first_checkout
        )
    ),
    (SELECT request_hash FROM checkout_fixture),
    'Checkout request hash should be persisted'
);

-- 4. Stripe expiration is persisted
SELECT ok(
    (
        SELECT stripe_session_expires_at IS NOT NULL
        FROM public.orders
        WHERE id = (
            SELECT (result->>'order_id')::uuid
            FROM first_checkout
        )
    ),
    'Stripe expiration should be persisted'
);

-- 5. Initial session ID is null
SELECT ok(
    (
        SELECT result->>'stripe_checkout_session_id' IS NULL
        FROM first_checkout
    ),
    'New checkout should not have a Stripe session'
);

-- =========================================================
-- Repeated checkout attempt
-- =========================================================

CREATE TEMP TABLE second_checkout AS
SELECT public.create_idempotent_checkout_order(
    product_id,
    2,
    access_token_hash,
    944,
    attempt_id,
    request_hash
) AS result
FROM checkout_fixture;

-- 6. Second checkout is reused
SELECT is(
    (SELECT (result->>'reused')::boolean FROM second_checkout),
    true,
    'Repeated checkout should be reused'
);

-- 7. Same order
SELECT is(
    (SELECT result->>'order_id' FROM second_checkout),
    (SELECT result->>'order_id' FROM first_checkout),
    'Repeated checkout should return the same order'
);

-- 8. Same reservation
SELECT is(
    (SELECT result->>'reservation_id' FROM second_checkout),
    (SELECT result->>'reservation_id' FROM first_checkout),
    'Repeated checkout should return the same reservation'
);

-- 9. Same Stripe expiration
SELECT is(
    (SELECT result->>'stripe_session_expires_at'
        FROM second_checkout),
    (SELECT result->>'stripe_session_expires_at'
        FROM first_checkout),
    'Stripe expiration should remain stable'
);

-- 10. Same reservation expiration
SELECT is(
    (SELECT result->>'expires_at' FROM second_checkout),
    (SELECT result->>'expires_at' FROM first_checkout),
    'Reservation expiration should remain stable'
);

-- 11. Only one order exists
SELECT is(
    (
        SELECT count(*)
        FROM public.orders
        WHERE checkout_attempt_id = (
            SELECT attempt_id FROM checkout_fixture
        )
    ),
    1::bigint,
    'Only one order should exist per checkout attempt'
);

-- 12. Only one order item exists
SELECT is(
    (
        SELECT count(*)
        FROM public.order_items
        WHERE order_id = (
            SELECT (result->>'order_id')::uuid
            FROM first_checkout
        )
    ),
    1::bigint,
    'Repeated checkout should not duplicate order items'
);

-- 13. Only two units are reserved
SELECT is(
    (
        SELECT sum(quantity)
        FROM public.stock_reservations
        WHERE product_id = (
            SELECT product_id FROM checkout_fixture
        )
        AND status = 'active'
    ),
    2::bigint,
    'Repeated checkout should not reserve additional stock'
);

-- =========================================================
-- Original price preservation
-- =========================================================

UPDATE public.products
SET price_cents = 4000
WHERE id = (
    SELECT product_id FROM checkout_fixture
);

CREATE TEMP TABLE repriced_checkout AS
SELECT public.create_idempotent_checkout_order(
    product_id,
    2,
    access_token_hash,
    944,
    attempt_id,
    request_hash
) AS result
FROM checkout_fixture;

-- 14. Original unit price
SELECT is(
    (
        SELECT (result->>'unit_price_cents')::integer
        FROM repriced_checkout
    ),
    3300,
    'Repeated checkout should preserve original unit price'
);

-- 15. Original subtotal
SELECT is(
    (
        SELECT (result->>'subtotal_cents')::integer
        FROM repriced_checkout
    ),
    6600,
    'Repeated checkout should preserve original subtotal'
);

-- 16. Original total
SELECT is(
    (
        SELECT (result->>'total_cents')::integer
        FROM repriced_checkout
    ),
    7544,
    'Repeated checkout should preserve original total'
);

-- =========================================================
-- Authentication and payload validation
-- =========================================================

-- 17. Different access token
SELECT throws_ok(
    $$
        SELECT public.create_idempotent_checkout_order(
            product_id,
            2,
            repeat('c', 64),
            944,
            attempt_id,
            request_hash
        )
        FROM checkout_fixture
    $$,
    'P0001',
    'Invalid checkout credentials',
    'Different access tokens should be rejected'
);

-- 18. Different request hash
SELECT throws_ok(
    $$
        SELECT public.create_idempotent_checkout_order(
            product_id,
            1,
            access_token_hash,
            472,
            attempt_id,
            repeat('d', 64)
        )
        FROM checkout_fixture
    $$,
    'P0001',
    'Checkout attempt payload mismatch',
    'Modified checkout payloads should be rejected'
);

-- 19. Invalid attempt ID
SELECT throws_ok(
    $$
        SELECT public.create_idempotent_checkout_order(
            product_id,
            2,
            access_token_hash,
            944,
            NULL,
            request_hash
        )
        FROM checkout_fixture
    $$,
    'P0001',
    'Invalid checkout parameters',
    'Null checkout attempt IDs should be rejected'
);

-- 20. Invalid request hash
SELECT throws_ok(
    $$
        SELECT public.create_idempotent_checkout_order(
            product_id,
            2,
            access_token_hash,
            944,
            attempt_id,
            'invalid-hash'
        )
        FROM checkout_fixture
    $$,
    'P0001',
    'Invalid checkout parameters',
    'Invalid request hashes should be rejected'
);

-- =========================================================
-- Existing Stripe session
-- =========================================================

SELECT public.attach_checkout_session(
    (result->>'order_id')::uuid,
    'cs_test_idempotency',
    (result->>'stripe_session_expires_at')::timestamptz
)
FROM first_checkout;

CREATE TEMP TABLE attached_checkout AS
SELECT public.create_idempotent_checkout_order(
    product_id,
    2,
    access_token_hash,
    944,
    attempt_id,
    request_hash
) AS result
FROM checkout_fixture;

-- 21. Existing session is returned
SELECT is(
    (
        SELECT result->>'stripe_checkout_session_id'
        FROM attached_checkout
    ),
    'cs_test_idempotency',
    'Repeated checkout should return the existing Stripe session'
);

-- =========================================================
-- Cancelled checkout
-- =========================================================

-- Simulate confirmed Stripe session expiration
SELECT public.release_reservation(
    (result->>'order_id')::uuid
)
FROM first_checkout;

-- 22. Cancelled checkout cannot be reused
SELECT throws_ok(
    $$
        SELECT public.create_idempotent_checkout_order(
            product_id,
            2,
            access_token_hash,
            944,
            attempt_id,
            request_hash
        )
        FROM checkout_fixture
    $$,
    'P0001',
    'Checkout attempt is no longer active',
    'Cancelled checkout attempts should not be reused'
);

-- =========================================================
-- Permissions
-- =========================================================

-- 23. Anonymous execution denied
SELECT ok(
    NOT has_function_privilege(
        'anon',
        'public.create_idempotent_checkout_order(uuid,integer,text,integer,uuid,text,text)',
        'EXECUTE'
    ),
    'Anonymous users should not create checkout orders'
);

-- 24. Authenticated execution denied
SELECT ok(
    NOT has_function_privilege(
        'authenticated',
        'public.create_idempotent_checkout_order(uuid,integer,text,integer,uuid,text,text)',
        'EXECUTE'
    ),
    'Authenticated users should not create checkout orders'
);

-- 25. Service role execution allowed
SELECT ok(
    has_function_privilege(
        'service_role',
        'public.create_idempotent_checkout_order(uuid,integer,text,integer,uuid,text,text)',
        'EXECUTE'
    ),
    'Service role should be allowed to create checkout orders'
);

SELECT * FROM finish();

ROLLBACK;
