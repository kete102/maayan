BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SET LOCAL search_path TO public, extensions;

SELECT plan(28);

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
VALUES
(
    '00000000-0000-4000-8000-000000000001',
    'test-checkout-product',
    'Test Bible',
    'Test product',
    'Product for checkout testing',
    3300,
    30,
    true
),
(
    '00000000-0000-4000-8000-000000000002',
    'test-inactive-product',
    'Inactive Bible',
    'Inactive product',
    'Product for checkout testing',
    3300,
    30,
    false
);

-- =========================================================
-- Successful checkout
-- =========================================================

CREATE TEMP TABLE checkout_result AS
SELECT public.create_checkout_order(
    p_product_id :=
        '00000000-0000-4000-8000-000000000001',
    p_quantity := 1,
    p_access_token_hash := 'test-checkout-success',
    p_shipping_cents := 495,
    p_discount_code := NULL
) AS result;

-- 1. Order ID
SELECT ok(
    (SELECT result->>'order_id' FROM checkout_result)
        IS NOT NULL,
    'Checkout should return an order ID'
);

-- 2. Order exists
SELECT is(
    (
        SELECT count(*)
        FROM public.orders
        WHERE access_token_hash = 'test-checkout-success'
    ),
    1::bigint,
    'Checkout should create exactly one order'
);

-- 3. Initial order status
SELECT is(
    (
        SELECT status
        FROM public.orders
        WHERE access_token_hash = 'test-checkout-success'
    ),
    'pending_payment',
    'Order should initially be pending payment'
);

-- 4. Unit price
SELECT is(
    (
        SELECT (result->>'unit_price_cents')::integer
        FROM checkout_result
    ),
    3300,
    'Unit price should be 3300 cents'
);

-- 5. Subtotal
SELECT is(
    (
        SELECT subtotal_cents
        FROM public.orders
        WHERE access_token_hash = 'test-checkout-success'
    ),
    3300,
    'Subtotal should be 3300 cents'
);

-- 6. Discount
SELECT is(
    (
        SELECT discount_cents
        FROM public.orders
        WHERE access_token_hash = 'test-checkout-success'
    ),
    0,
    'Discount should be zero'
);

-- 7. Shipping
SELECT is(
    (
        SELECT shipping_cents
        FROM public.orders
        WHERE access_token_hash = 'test-checkout-success'
    ),
    495,
    'Shipping should be 495 cents'
);

-- 8. Total
SELECT is(
    (
        SELECT total_cents
        FROM public.orders
        WHERE access_token_hash = 'test-checkout-success'
    ),
    3795,
    'Total should be 3795 cents'
);

-- 9. Currency
SELECT is(
    (
        SELECT currency
        FROM public.orders
        WHERE access_token_hash = 'test-checkout-success'
    ),
    'eur',
    'Order currency should be EUR'
);

-- 10. Discount code
SELECT ok(
    (
        SELECT discount_code IS NULL
        FROM public.orders
        WHERE access_token_hash = 'test-checkout-success'
    ),
    'Order should not have a discount code'
);

-- =========================================================
-- Order items
-- =========================================================

-- 11. Order item count
SELECT is(
    (
        SELECT count(*)
        FROM public.order_items AS oi
        JOIN public.orders AS o ON o.id = oi.order_id
        WHERE o.access_token_hash = 'test-checkout-success'
    ),
    1::bigint,
    'Order should contain exactly one item'
);

-- 12. Order item quantity
SELECT is(
    (
        SELECT oi.quantity
        FROM public.order_items AS oi
        JOIN public.orders AS o ON o.id = oi.order_id
        WHERE o.access_token_hash = 'test-checkout-success'
    ),
    1,
    'Order item quantity should be one'
);

-- 13. Product name snapshot
SELECT is(
    (
        SELECT oi.product_name
        FROM public.order_items AS oi
        JOIN public.orders AS o ON o.id = oi.order_id
        WHERE o.access_token_hash = 'test-checkout-success'
    ),
    'Test Bible',
    'Order item should preserve the product name'
);

-- 14. Product price snapshot
SELECT is(
    (
        SELECT oi.unit_price_cents
        FROM public.order_items AS oi
        JOIN public.orders AS o ON o.id = oi.order_id
        WHERE o.access_token_hash = 'test-checkout-success'
    ),
    3300,
    'Order item should preserve the product price'
);

-- =========================================================
-- Stock reservation
-- =========================================================

-- 15. Reservation status
SELECT is(
    (
        SELECT r.status
        FROM public.stock_reservations AS r
        JOIN public.orders AS o ON o.id = r.order_id
        WHERE o.access_token_hash = 'test-checkout-success'
    ),
    'active',
    'Stock reservation should be active'
);

-- 16. Reservation quantity
SELECT is(
    (
        SELECT r.quantity
        FROM public.stock_reservations AS r
        JOIN public.orders AS o ON o.id = r.order_id
        WHERE o.access_token_hash = 'test-checkout-success'
    ),
    1,
    'Stock reservation quantity should be one'
);

-- 17. Reservation expiration
SELECT ok(
    (
        SELECT
            r.expires_at BETWEEN
                r.created_at + interval '30 minutes'
                AND r.created_at + interval '30 minutes 5 seconds'
        FROM public.stock_reservations AS r
        JOIN public.orders AS o ON o.id = r.order_id
        WHERE o.access_token_hash = 'test-checkout-success'
    ),
    'Stock reservation should expire after approximately 30 minutes'
);

-- 18. Physical stock
SELECT is(
    (
        SELECT stock
        FROM public.products
        WHERE id = '00000000-0000-4000-8000-000000000001'
    ),
    30,
    'Checkout should not deduct physical stock'
);

-- 19. Available stock
SELECT is(
    (
        SELECT p.stock - COALESCE(
            (
                SELECT SUM(r.quantity)
                FROM public.stock_reservations AS r
                WHERE r.product_id = p.id
                    AND r.status = 'active'
            ),
            0
        )
        FROM public.products AS p
        WHERE p.id = '00000000-0000-4000-8000-000000000001'
    ),
    29::bigint,
    'Available stock should be 29 units'
);

-- =========================================================
-- Invalid checkout parameters
-- =========================================================

-- 20. Invalid quantity
SELECT throws_ok(
    $$
        SELECT public.create_checkout_order(
            '00000000-0000-4000-8000-000000000001',
            0,
            'test-checkout-invalid-quantity',
            495,
            NULL
        )
    $$,
    'P0001',
    'Invalid checkout parameters',
    'Checkout should reject a quantity of zero'
);

-- 21. Negative shipping
SELECT throws_ok(
    $$
        SELECT public.create_checkout_order(
            '00000000-0000-4000-8000-000000000001',
            1,
            'test-checkout-invalid-shipping',
            -100,
            NULL
        )
    $$,
    'P0001',
    'Invalid checkout parameters',
    'Checkout should reject negative shipping costs'
);

-- 22. Nonexistent product
SELECT throws_ok(
    $$
        SELECT public.create_checkout_order(
            '00000000-0000-4000-8000-000000000099',
            1,
            'test-checkout-nonexistent-product',
            495,
            NULL
        )
    $$,
    'P0001',
    'Product is unavailable',
    'Checkout should reject nonexistent products'
);

-- 23. Inactive product
SELECT throws_ok(
    $$
        SELECT public.create_checkout_order(
            '00000000-0000-4000-8000-000000000002',
            1,
            'test-checkout-inactive-product',
            495,
            NULL
        )
    $$,
    'P0001',
    'Product is unavailable',
    'Checkout should reject inactive products'
);

-- =========================================================
-- Maximum checkout quantity
-- =========================================================

-- 24. Quantity above maximum
SELECT throws_ok(
    $$
        SELECT public.create_checkout_order(
            '00000000-0000-4000-8000-000000000001',
            3,
            'test-checkout-quantity-above-limit',
            495,
            NULL
        )
    $$,
    'P0001',
    'Invalid checkout parameters',
    'Checkout should reject quantities above two'
);

-- 25. Negative quantity
SELECT throws_ok(
    $$
        SELECT public.create_checkout_order(
            '00000000-0000-4000-8000-000000000001',
            -1,
            'test-checkout-negative-quantity',
            495,
            NULL
        )
    $$,
    'P0001',
    'Invalid checkout parameters',
    'Checkout should reject negative quantities'
);

-- 26. Null quantity
SELECT throws_ok(
    $$
        SELECT public.create_checkout_order(
            '00000000-0000-4000-8000-000000000001',
            NULL,
            'test-checkout-null-quantity',
            495,
            NULL
        )
    $$,
    'P0001',
    'Invalid checkout parameters',
    'Checkout should reject null quantities'
);

-- =========================================================
-- Insufficient stock
-- =========================================================

-- One unit is already reserved.
-- Reducing physical stock to two leaves one available unit.

UPDATE public.products
SET stock = 2
WHERE id = '00000000-0000-4000-8000-000000000001';

-- 27. Insufficient stock
SELECT throws_ok(
    $$
        SELECT public.create_checkout_order(
            '00000000-0000-4000-8000-000000000001',
            2,
            'test-checkout-insufficient-stock',
            495,
            NULL
        )
    $$,
    'P0001',
    'Insufficient stock',
    'Checkout should reject quantities above available stock'
);

-- 28. Transaction atomicity
SELECT ok(
    NOT EXISTS (
        SELECT 1
        FROM public.orders
        WHERE access_token_hash IN (
            'test-checkout-invalid-quantity',
            'test-checkout-invalid-shipping',
            'test-checkout-nonexistent-product',
            'test-checkout-inactive-product',
            'test-checkout-quantity-above-limit',
            'test-checkout-negative-quantity',
            'test-checkout-null-quantity',
            'test-checkout-insufficient-stock'
        )
    )
    AND (
        SELECT count(*)
        FROM public.stock_reservations
        WHERE product_id =
            '00000000-0000-4000-8000-000000000001'
    ) = 1
    AND (
        SELECT count(*)
        FROM public.order_items
        WHERE product_id =
            '00000000-0000-4000-8000-000000000001'
    ) = 1,
    'Failed checkouts should not leave residual data'
);

-- =========================================================
-- Finish
-- =========================================================

SELECT * FROM finish();

ROLLBACK;
