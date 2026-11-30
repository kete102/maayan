
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SET LOCAL search_path TO public, extensions;

SELECT plan(30);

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
    'test-reservation-product',
    'Test Bible',
    'Test product',
    'Product for reservation testing',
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
    'paid@example.com',
    'Test',
    'Customer',
    now(),
    'TEST-PAID',
    now() + interval '1 month',
    'sent'
),
(
    'cancelled@example.com',
    'Test',
    'Customer',
    now(),
    'TEST-CANCELLED',
    now() + interval '1 month',
    'sent'
);

-- =========================================================
-- Successful payment
-- =========================================================

CREATE TEMP TABLE paid_checkout AS
SELECT public.create_checkout_order(
    '00000000-0000-4000-8000-000000000001',
    2,
    'test-reservation-paid',
    495,
    'TEST-PAID'
) AS result;

-- 1. Confirm payment
SELECT is(
    public.consume_reservation(
        (SELECT (result->>'order_id')::uuid
         FROM paid_checkout)
    ),
    'paid',
    'Consuming a reservation should return paid'
);

-- 2. Persisted order status
SELECT is(
    (
        SELECT status
        FROM public.orders
        WHERE access_token_hash = 'test-reservation-paid'
    ),
    'paid',
    'Order status should be paid'
);

-- 3. Payment timestamp
SELECT ok(
    (
        SELECT paid_at IS NOT NULL
        FROM public.orders
        WHERE access_token_hash = 'test-reservation-paid'
    ),
    'Paid order should have a payment timestamp'
);

-- 4. Physical stock
SELECT is(
    (
        SELECT stock
        FROM public.products
        WHERE id = '00000000-0000-4000-8000-000000000001'
    ),
    28,
    'Payment should deduct two units from physical stock'
);

-- 5. Reservation status
SELECT is(
    (
        SELECT status
        FROM public.stock_reservations
        WHERE order_id = (
            SELECT (result->>'order_id')::uuid
            FROM paid_checkout
        )
    ),
    'consumed',
    'Stock reservation should be consumed'
);

-- 6. Reservation quantity
SELECT is(
    (
        SELECT quantity
        FROM public.stock_reservations
        WHERE order_id = (
            SELECT (result->>'order_id')::uuid
            FROM paid_checkout
        )
    ),
    2,
    'Consumed reservation should preserve its quantity'
);

-- 7. Discount consumption timestamp
SELECT ok(
    (
        SELECT discount_code_used_at IS NOT NULL
        FROM public.waitlist
        WHERE discount_code = 'TEST-PAID'
    ),
    'Payment should consume the discount code'
);

-- 8. Discount ownership
SELECT is(
    (
        SELECT discount_code_used_order_id
        FROM public.waitlist
        WHERE discount_code = 'TEST-PAID'
    ),
    (
        SELECT (result->>'order_id')::uuid
        FROM paid_checkout
    ),
    'Consumed discount should reference the paid order'
);

-- 9. Discount reservation cleared
SELECT ok(
    (
        SELECT
            discount_code_reserved_order_id IS NULL
            AND discount_code_reserved_until IS NULL
        FROM public.waitlist
        WHERE discount_code = 'TEST-PAID'
    ),
    'Consumed discount should no longer be reserved'
);

-- =========================================================
-- Payment idempotency
-- =========================================================

CREATE TEMP TABLE payment_snapshot AS
SELECT
    o.paid_at,
    w.discount_code_used_at
FROM public.orders AS o
JOIN public.waitlist AS w
    ON w.discount_code_used_order_id = o.id
WHERE o.access_token_hash = 'test-reservation-paid';

-- 10. Duplicate payment confirmation
SELECT is(
    public.consume_reservation(
        (SELECT (result->>'order_id')::uuid
         FROM paid_checkout)
    ),
    'paid',
    'Repeated payment confirmation should return paid'
);

-- 11. Stock remains unchanged
SELECT is(
    (
        SELECT stock
        FROM public.products
        WHERE id = '00000000-0000-4000-8000-000000000001'
    ),
    28,
    'Repeated payment should not deduct stock again'
);

-- 12. Payment timestamp remains unchanged
SELECT is(
    (
        SELECT paid_at
        FROM public.orders
        WHERE access_token_hash = 'test-reservation-paid'
    ),
    (SELECT paid_at FROM payment_snapshot),
    'Repeated payment should preserve the original payment timestamp'
);

-- 13. Discount timestamp remains unchanged
SELECT is(
    (
        SELECT discount_code_used_at
        FROM public.waitlist
        WHERE discount_code = 'TEST-PAID'
    ),
    (SELECT discount_code_used_at FROM payment_snapshot),
    'Repeated payment should preserve the discount consumption timestamp'
);

-- =========================================================
-- Checkout cancellation
-- =========================================================

CREATE TEMP TABLE cancelled_checkout AS
SELECT public.create_checkout_order(
    '00000000-0000-4000-8000-000000000001',
    2,
    'test-reservation-cancelled',
    495,
    'TEST-CANCELLED'
) AS result;

-- 14. Cancel checkout
SELECT is(
    public.release_reservation(
        (SELECT (result->>'order_id')::uuid
         FROM cancelled_checkout)
    ),
    'cancelled',
    'Releasing a reservation should return cancelled'
);

-- 15. Persisted cancellation status
SELECT is(
    (
        SELECT status
        FROM public.orders
        WHERE access_token_hash = 'test-reservation-cancelled'
    ),
    'cancelled',
    'Cancelled order should have cancelled status'
);

-- 16. Reservation released
SELECT is(
    (
        SELECT status
        FROM public.stock_reservations
        WHERE order_id = (
            SELECT (result->>'order_id')::uuid
            FROM cancelled_checkout
        )
    ),
    'released',
    'Cancelled order should release its stock reservation'
);

-- 17. Physical stock unchanged
SELECT is(
    (
        SELECT stock
        FROM public.products
        WHERE id = '00000000-0000-4000-8000-000000000001'
    ),
    28,
    'Cancellation should not modify physical stock'
);

-- 18. Discount released
SELECT ok(
    (
        SELECT
            discount_code_reserved_order_id IS NULL
            AND discount_code_reserved_until IS NULL
            AND discount_code_used_at IS NULL
            AND discount_code_used_order_id IS NULL
        FROM public.waitlist
        WHERE discount_code = 'TEST-CANCELLED'
    ),
    'Cancellation should release the discount code'
);

-- 19. No payment timestamp
SELECT ok(
    (
        SELECT paid_at IS NULL
        FROM public.orders
        WHERE access_token_hash = 'test-reservation-cancelled'
    ),
    'Cancelled unpaid order should not have a payment timestamp'
);

-- =========================================================
-- Reusing released stock and discount
-- =========================================================

CREATE TEMP TABLE reused_checkout AS
SELECT public.create_checkout_order(
    '00000000-0000-4000-8000-000000000001',
    28,
    'test-reservation-reused',
    495,
    'TEST-CANCELLED'
) AS result;

-- 20. Released stock can be reserved again
SELECT is(
    (
        SELECT quantity
        FROM public.stock_reservations
        WHERE order_id = (
            SELECT (result->>'order_id')::uuid
            FROM reused_checkout
        )
    ),
    28,
    'All remaining stock should be available after cancellation'
);

-- 21. Released discount can be reserved again
SELECT is(
    (
        SELECT discount_code_reserved_order_id
        FROM public.waitlist
        WHERE discount_code = 'TEST-CANCELLED'
    ),
    (
        SELECT (result->>'order_id')::uuid
        FROM reused_checkout
    ),
    'Released discount should be reusable by another order'
);

-- =========================================================
-- Cancellation idempotency
-- =========================================================

-- 22. Repeated cancellation
SELECT is(
    public.release_reservation(
        (SELECT (result->>'order_id')::uuid
         FROM cancelled_checkout)
    ),
    'cancelled',
    'Repeated cancellation should return cancelled'
);

-- 23. New order remains pending
SELECT is(
    (
        SELECT status
        FROM public.orders
        WHERE access_token_hash = 'test-reservation-reused'
    ),
    'pending_payment',
    'Repeated cancellation should not affect the new order'
);

-- 24. New reservation remains active
SELECT is(
    (
        SELECT status
        FROM public.stock_reservations
        WHERE order_id = (
            SELECT (result->>'order_id')::uuid
            FROM reused_checkout
        )
    ),
    'active',
    'Repeated cancellation should preserve the new reservation'
);

-- 25. Discount remains reserved by the new order
SELECT is(
    (
        SELECT discount_code_reserved_order_id
        FROM public.waitlist
        WHERE discount_code = 'TEST-CANCELLED'
    ),
    (
        SELECT (result->>'order_id')::uuid
        FROM reused_checkout
    ),
    'Repeated cancellation should not release another order discount'
);

-- =========================================================
-- Paid order protection
-- =========================================================

-- 26. Attempt to cancel a paid order
SELECT is(
    public.release_reservation(
        (SELECT (result->>'order_id')::uuid
         FROM paid_checkout)
    ),
    'paid',
    'Paid order should be protected against reservation release'
);

-- 27. Consumed reservation remains consumed
SELECT is(
    (
        SELECT status
        FROM public.stock_reservations
        WHERE order_id = (
            SELECT (result->>'order_id')::uuid
            FROM paid_checkout
        )
    ),
    'consumed',
    'Paid order reservation should remain consumed'
);

-- 28. Used discount remains used
SELECT ok(
    (
        SELECT
            discount_code_used_at IS NOT NULL
            AND discount_code_used_order_id = (
                SELECT (result->>'order_id')::uuid
                FROM paid_checkout
            )
            AND discount_code_reserved_order_id IS NULL
            AND discount_code_reserved_until IS NULL
        FROM public.waitlist
        WHERE discount_code = 'TEST-PAID'
    ),
    'Paid order discount should remain consumed'
);

-- =========================================================
-- Late payment confirmation
-- =========================================================

-- 29. Payment received after cancellation
SELECT is(
    public.consume_reservation(
        (SELECT (result->>'order_id')::uuid
         FROM cancelled_checkout)
    ),
    'pending_refund',
    'Late payment for a cancelled order should require a refund'
);

-- 30. Late payment should not affect another order
SELECT ok(
    (
        SELECT stock
        FROM public.products
        WHERE id = '00000000-0000-4000-8000-000000000001'
    ) = 28
    AND (
        SELECT status = 'pending_refund'
            AND paid_at IS NOT NULL
        FROM public.orders
        WHERE access_token_hash = 'test-reservation-cancelled'
    )
    AND (
        SELECT status = 'active' AND quantity = 28
        FROM public.stock_reservations
        WHERE order_id = (
            SELECT (result->>'order_id')::uuid
            FROM reused_checkout
        )
    )
    AND (
        SELECT discount_code_reserved_order_id
        FROM public.waitlist
        WHERE discount_code = 'TEST-CANCELLED'
    ) = (
        SELECT (result->>'order_id')::uuid
        FROM reused_checkout
    ),
    'Late payment should preserve stock and another order reservation'
);

-- =========================================================
-- Finish
-- =========================================================

SELECT * FROM finish();

ROLLBACK;

