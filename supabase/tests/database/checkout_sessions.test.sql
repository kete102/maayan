BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SET LOCAL search_path TO public, extensions;

SELECT plan(20);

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
    'test-checkout-session-product',
    'Test Bible',
    'Test product',
    'Product for checkout session testing',
    3300,
    30,
    true
);

INSERT INTO public.waitlist (
    user_email,
    user_name,
    user_last_name,
    privacy_accepted_at,
    discount_code,
    discount_code_expires_at,
    confirmation_email_status
)
VALUES (
    'session@example.com',
    'Test',
    'Customer',
    now(),
    'TEST-SESSION',
    now() + interval '1 month',
    'sent'
);

CREATE TEMP TABLE checkout_result AS
SELECT public.create_checkout_order(
    '00000000-0000-4000-8000-000000000001',
    2,
    'test-session-order',
    944,
    'TEST-SESSION'
) AS result;

CREATE TEMP TABLE session_fixture AS
SELECT
    (result->>'order_id')::uuid AS order_id,
    'cs_test_maayan_session'::text AS session_id,
    now() + interval '31 minutes' AS expires_at
FROM checkout_result;

-- =========================================================
-- Successful session attachment
-- =========================================================

-- 1. Attach session
SELECT lives_ok(
    $$
        SELECT public.attach_checkout_session(
            order_id,
            session_id,
            expires_at
        )
        FROM session_fixture
    $$,
    'Checkout session should be attached successfully'
);

-- 2. Persisted session ID
SELECT is(
    (
        SELECT stripe_checkout_session_id
        FROM public.orders
        WHERE id = (
            SELECT order_id FROM session_fixture
        )
    ),
    (SELECT session_id FROM session_fixture),
    'Order should preserve the Stripe session ID'
);

-- 3. Order remains pending
SELECT is(
    (
        SELECT status
        FROM public.orders
        WHERE id = (
            SELECT order_id FROM session_fixture
        )
    ),
    'pending_payment',
    'Attaching a session should not mark the order as paid'
);

-- 4. Stock expiration synchronized
SELECT is(
    (
        SELECT expires_at
        FROM public.stock_reservations
        WHERE order_id = (
            SELECT order_id FROM session_fixture
        )
    ),
    (SELECT expires_at FROM session_fixture),
    'Stock reservation expiration should match Stripe'
);

-- 5. Discount expiration synchronized
SELECT is(
    (
        SELECT discount_code_reserved_until
        FROM public.waitlist
        WHERE discount_code = 'TEST-SESSION'
    ),
    (SELECT expires_at FROM session_fixture),
    'Discount reservation expiration should match Stripe'
);

-- 6. Reservation remains active
SELECT is(
    (
        SELECT status
        FROM public.stock_reservations
        WHERE order_id = (
            SELECT order_id FROM session_fixture
        )
    ),
    'active',
    'Stock reservation should remain active'
);

-- 7. Physical stock remains unchanged
SELECT is(
    (
        SELECT stock
        FROM public.products
        WHERE id =
            '00000000-0000-4000-8000-000000000001'
    ),
    30,
    'Attaching a session should not deduct physical stock'
);

-- =========================================================
-- Session idempotency
-- =========================================================

-- 8. Repeated attachment
SELECT lives_ok(
    $$
        SELECT public.attach_checkout_session(
            order_id,
            session_id,
            expires_at
        )
        FROM session_fixture
    $$,
    'Attaching the same session twice should succeed'
);

-- 9. Expiration remains unchanged
SELECT is(
    (
        SELECT expires_at
        FROM public.stock_reservations
        WHERE order_id = (
            SELECT order_id FROM session_fixture
        )
    ),
    (SELECT expires_at FROM session_fixture),
    'Repeated attachment should preserve expiration'
);

-- 10. Reject a different session
SELECT throws_ok(
    $$
        SELECT public.attach_checkout_session(
            order_id,
            'cs_test_different_session',
            expires_at
        )
        FROM session_fixture
    $$,
    'P0001',
    'Order already has a checkout session',
    'An existing session should not be overwritten'
);

-- 11. Original session remains unchanged
SELECT is(
    (
        SELECT stripe_checkout_session_id
        FROM public.orders
        WHERE id = (
            SELECT order_id FROM session_fixture
        )
    ),
    (SELECT session_id FROM session_fixture),
    'Rejected attachment should preserve the original session'
);

-- =========================================================
-- Invalid parameters
-- =========================================================

-- 12. Null order ID
SELECT throws_ok(
    $$
        SELECT public.attach_checkout_session(
            NULL,
            'cs_test_invalid',
            now() + interval '31 minutes'
        )
    $$,
    'P0001',
    'Invalid checkout session parameters',
    'Null order IDs should be rejected'
);

-- 13. Empty session ID
SELECT throws_ok(
    $$
        SELECT public.attach_checkout_session(
            order_id,
            '',
            expires_at
        )
        FROM session_fixture
    $$,
    'P0001',
    'Invalid checkout session parameters',
    'Empty session IDs should be rejected'
);

-- 14. Null expiration
SELECT throws_ok(
    $$
        SELECT public.attach_checkout_session(
            order_id,
            session_id,
            NULL
        )
        FROM session_fixture
    $$,
    'P0001',
    'Invalid checkout session parameters',
    'Null expiration should be rejected'
);

-- 15. Nonexistent order
SELECT throws_ok(
    $$
        SELECT public.attach_checkout_session(
            '00000000-0000-4000-8000-000000000099',
            'cs_test_nonexistent',
            now() + interval '31 minutes'
        )
    $$,
    'P0001',
    'Order not found',
    'Nonexistent orders should be rejected'
);

-- =========================================================
-- Invalid expiration
-- =========================================================

CREATE TEMP TABLE expired_checkout AS
SELECT public.create_checkout_order(
    '00000000-0000-4000-8000-000000000001',
    1,
    'test-session-expired',
    472,
    NULL
) AS result;

-- 16. Expiration in the past
SELECT throws_ok(
    $$
        SELECT public.attach_checkout_session(
            (result->>'order_id')::uuid,
            'cs_test_expired',
            now() - interval '1 minute'
        )
        FROM expired_checkout
    $$,
    'P0001',
    'Invalid checkout session expiration',
    'Expired sessions should be rejected'
);

-- 17. Failed attachment leaves order unchanged
SELECT ok(
    (
        SELECT stripe_checkout_session_id IS NULL
        FROM public.orders
        WHERE access_token_hash = 'test-session-expired'
    ),
    'Failed attachment should not persist a session ID'
);

-- =========================================================
-- Permissions
-- =========================================================

-- 18. Anonymous execution denied
SELECT ok(
    NOT has_function_privilege(
        'anon',
        'public.attach_checkout_session(uuid,text,timestamptz)',
        'EXECUTE'
    ),
    'Anonymous users should not attach checkout sessions'
);

-- 19. Authenticated execution denied
SELECT ok(
    NOT has_function_privilege(
        'authenticated',
        'public.attach_checkout_session(uuid,text,timestamptz)',
        'EXECUTE'
    ),
    'Authenticated users should not attach checkout sessions'
);

-- 20. Service role execution allowed
SELECT ok(
    has_function_privilege(
        'service_role',
        'public.attach_checkout_session(uuid,text,timestamptz)',
        'EXECUTE'
    ),
    'Service role should be allowed to attach checkout sessions'
);

-- =========================================================
-- Finish
-- =========================================================

SELECT * FROM finish();

ROLLBACK;
