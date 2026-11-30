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
    'test-discount-product',
    'Test Bible',
    'Test product',
    'Product for discount testing',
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
VALUES
(
    'valid@example.com',
    'Test',
    'Customer',
    now(),
    'TEST-VALID',
    now() + interval '1 month',
    'sent'
),
(
    'expired@example.com',
    'Test',
    'Customer',
    now(),
    'TEST-EXPIRED',
    now() - interval '1 day',
    'sent'
),
(
    'used@example.com',
    'Test',
    'Customer',
    now(),
    'TEST-USED',
    now() + interval '1 month',
    'sent'
),
(
    'multiple@example.com',
    'Test',
    'Customer',
    now(),
    'TEST-MULTIPLE',
    now() + interval '1 month',
    'sent'
);

-- =========================================================
-- Valid discount
-- =========================================================

CREATE TEMP TABLE discount_checkout AS
SELECT public.create_checkout_order(
    '00000000-0000-4000-8000-000000000001',
    1,
    'test-discount-valid',
    495,
    'TEST-VALID'
) AS result;

-- 1. Discount amount
SELECT is(
    (SELECT (result->>'discount_cents')::integer
     FROM discount_checkout),
    500,
    'Valid discount should deduct 500 cents'
);

-- 2. Subtotal
SELECT is(
    (SELECT (result->>'subtotal_cents')::integer
     FROM discount_checkout),
    3300,
    'Discount should not modify the subtotal'
);

-- 3. Total
SELECT is(
    (SELECT (result->>'total_cents')::integer
     FROM discount_checkout),
    3295,
    'Discounted total should be 3295 cents'
);

-- 4. Persisted discount code
SELECT is(
    (
        SELECT discount_code
        FROM public.orders
        WHERE access_token_hash = 'test-discount-valid'
    ),
    'TEST-VALID',
    'Order should preserve the discount code'
);

-- 5. Persisted discount amount
SELECT is(
    (
        SELECT discount_cents
        FROM public.orders
        WHERE access_token_hash = 'test-discount-valid'
    ),
    500,
    'Order should preserve the discount amount'
);

-- =========================================================
-- Discount reservation
-- =========================================================

-- 6. Reservation belongs to the order
SELECT is(
    (
        SELECT discount_code_reserved_order_id
        FROM public.waitlist
        WHERE discount_code = 'TEST-VALID'
    ),
    (
        SELECT (result->>'order_id')::uuid
        FROM discount_checkout
    ),
    'Discount should be reserved for the correct order'
);

-- 7. Reservation expiration
SELECT ok(
    (
        SELECT discount_code_reserved_until
            > clock_timestamp()
        FROM public.waitlist
        WHERE discount_code = 'TEST-VALID'
    ),
    'Discount reservation should have a future expiration'
);

-- 8. Discount is not consumed
SELECT ok(
    (
        SELECT discount_code_used_at IS NULL
        FROM public.waitlist
        WHERE discount_code = 'TEST-VALID'
    ),
    'Reserved discount should not be marked as used'
);

-- 9. Used order is null
SELECT ok(
    (
        SELECT discount_code_used_order_id IS NULL
        FROM public.waitlist
        WHERE discount_code = 'TEST-VALID'
    ),
    'Reserved discount should not have a used order'
);

-- 10. Reservation idempotency
SELECT is(
    public.reserve_discount_code(
        (
            SELECT (result->>'order_id')::uuid
            FROM discount_checkout
        ),
        'TEST-VALID'
    ),
    500,
    'Reserving the same discount for the same order should be idempotent'
);

-- =========================================================
-- Already reserved discount
-- =========================================================

-- 11. Reject reservation by another order
SELECT throws_ok(
    $$
        SELECT public.create_checkout_order(
            '00000000-0000-4000-8000-000000000001',
            1,
            'test-discount-reserved',
            495,
            'TEST-VALID'
        )
    $$,
    'P0001',
    'Discount code already reserved',
    'Discount reserved by another order should be rejected'
);

-- 12. Original reservation remains unchanged
SELECT is(
    (
        SELECT discount_code_reserved_order_id
        FROM public.waitlist
        WHERE discount_code = 'TEST-VALID'
    ),
    (
        SELECT (result->>'order_id')::uuid
        FROM discount_checkout
    ),
    'Failed checkout should preserve the original discount reservation'
);

-- =========================================================
-- Nonexistent discount
-- =========================================================

-- 13. Reject nonexistent discount
SELECT throws_ok(
    $$
        SELECT public.create_checkout_order(
            '00000000-0000-4000-8000-000000000001',
            1,
            'test-discount-nonexistent',
            495,
            'DOES-NOT-EXIST'
        )
    $$,
    'P0001',
    'Invalid discount code',
    'Nonexistent discount should be rejected'
);

-- =========================================================
-- Expired discount
-- =========================================================

-- 14. Reject expired discount
SELECT throws_ok(
    $$
        SELECT public.create_checkout_order(
            '00000000-0000-4000-8000-000000000001',
            1,
            'test-discount-expired',
            495,
            'TEST-EXPIRED'
        )
    $$,
    'P0001',
    'Discount code expired',
    'Expired discount should be rejected'
);

-- 15. Expired discount remains untouched
SELECT ok(
    (
        SELECT
            discount_code_reserved_order_id IS NULL
            AND discount_code_reserved_until IS NULL
            AND discount_code_used_at IS NULL
            AND discount_code_used_order_id IS NULL
        FROM public.waitlist
        WHERE discount_code = 'TEST-EXPIRED'
    ),
    'Expired discount should remain unreserved and unused'
);

-- =========================================================
-- Used discount
-- =========================================================

CREATE TEMP TABLE used_discount_checkout AS
SELECT public.create_checkout_order(
    '00000000-0000-4000-8000-000000000001',
    1,
    'test-discount-first-use',
    495,
    'TEST-USED'
) AS result;

-- 16. Confirm first purchase
SELECT is(
    public.consume_reservation(
        (
            SELECT (result->>'order_id')::uuid
            FROM used_discount_checkout
        )
    ),
    'paid',
    'First purchase using the discount should succeed'
);

-- 17. Discount is marked as used
SELECT ok(
    (
        SELECT discount_code_used_at IS NOT NULL
        FROM public.waitlist
        WHERE discount_code = 'TEST-USED'
    ),
    'Confirmed purchase should consume the discount'
);

-- 18. Discount belongs to the paid order
SELECT is(
    (
        SELECT discount_code_used_order_id
        FROM public.waitlist
        WHERE discount_code = 'TEST-USED'
    ),
    (
        SELECT (result->>'order_id')::uuid
        FROM used_discount_checkout
    ),
    'Consumed discount should reference the paid order'
);

-- 19. Reservation fields are cleared
SELECT ok(
    (
        SELECT
            discount_code_reserved_order_id IS NULL
            AND discount_code_reserved_until IS NULL
        FROM public.waitlist
        WHERE discount_code = 'TEST-USED'
    ),
    'Consumed discount should no longer be reserved'
);

-- 20. Reject discount reuse
SELECT throws_ok(
    $$
        SELECT public.create_checkout_order(
            '00000000-0000-4000-8000-000000000001',
            1,
            'test-discount-second-use',
            495,
            'TEST-USED'
        )
    $$,
    'P0001',
    'Discount code already used',
    'Consumed discount should not be reusable'
);

-- =========================================================
-- Multiple units and code normalization
-- =========================================================

CREATE TEMP TABLE multiple_discount_checkout AS
SELECT public.create_checkout_order(
    '00000000-0000-4000-8000-000000000001',
    2,
    'test-discount-multiple',
    495,
    '  TEST-MULTIPLE  '
) AS result;

-- 21. Discount applies once per order
SELECT is(
    (
        SELECT (result->>'discount_cents')::integer
        FROM multiple_discount_checkout
    ),
    500,
    'Discount should apply once regardless of quantity'
);

-- 22. Multiple units total
SELECT is(
    (
        SELECT (result->>'total_cents')::integer
        FROM multiple_discount_checkout
    ),
    6595,
    'Two units with a discount should total 6595 cents'
);

-- 23. Discount code normalization
SELECT is(
    (
        SELECT discount_code
        FROM public.orders
        WHERE access_token_hash = 'test-discount-multiple'
    ),
    'TEST-MULTIPLE',
    'Discount code should be trimmed before validation'
);

-- =========================================================
-- Empty discount
-- =========================================================

CREATE TEMP TABLE empty_discount_checkout AS
SELECT public.create_checkout_order(
    '00000000-0000-4000-8000-000000000001',
    1,
    'test-discount-empty',
    495,
    '   '
) AS result;

-- 24. Empty discount is treated as null
SELECT ok(
    (
        SELECT
            discount_code IS NULL
            AND discount_cents = 0
            AND total_cents = 3795
        FROM public.orders
        WHERE access_token_hash = 'test-discount-empty'
    ),
    'Empty discount should be treated as no discount'
);

-- =========================================================
-- Transaction atomicity
-- =========================================================

-- 25. Failed checkouts should not leave residual data
SELECT ok(
    NOT EXISTS (
        SELECT 1
        FROM public.orders
        WHERE access_token_hash IN (
            'test-discount-reserved',
            'test-discount-nonexistent',
            'test-discount-expired',
            'test-discount-second-use'
        )
    )
    AND (
        SELECT count(*)
        FROM public.order_items
        WHERE product_id =
            '00000000-0000-4000-8000-000000000001'
    ) = 4
    AND (
        SELECT count(*)
        FROM public.stock_reservations
        WHERE product_id =
            '00000000-0000-4000-8000-000000000001'
    ) = 4
    AND (
        SELECT count(*)
        FROM public.stock_reservations
        WHERE product_id =
            '00000000-0000-4000-8000-000000000001'
            AND status = 'active'
    ) = 3
    AND (
        SELECT COALESCE(sum(quantity), 0)
        FROM public.stock_reservations
        WHERE product_id =
            '00000000-0000-4000-8000-000000000001'
            AND status = 'active'
    ) = 4
    AND (
        SELECT stock
        FROM public.products
        WHERE id =
            '00000000-0000-4000-8000-000000000001'
    ) = 29,
    'Failed discount checkouts should not leave residual data'
);

-- =========================================================
-- Finish
-- =========================================================

SELECT * FROM finish();

ROLLBACK;
