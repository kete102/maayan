BEGIN;

SELECT plan(26);

-- Fixtures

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
    'test-checkout-customer',
    'Test Bible',
    'Test short description',
    'Test product description',
    3300,
    30,
    true
);

CREATE TEMP TABLE customer_fixture AS
SELECT
    '{
        "firstName": "Test",
        "lastName": "Customer",
        "email": "customer@example.com",
        "phone": "+34600000000"
    }'::jsonb AS customer,
    '{
        "addressLine1": "Calle de prueba 10",
        "addressLine2": "2A",
        "city": "Madrid",
        "province": "Madrid",
        "postalCode": "28001",
        "country": "ES"
    }'::jsonb AS address;

-- Create checkout

CREATE TEMP TABLE customer_checkout AS
SELECT public.create_idempotent_checkout_order(
    '00000000-0000-4000-8000-000000000001',
    2,
    repeat('a', 64),
    944,
    '00000000-0000-4000-8000-000000000010',
    repeat('b', 64),
    customer,
    address
) AS result
FROM customer_fixture;

CREATE TEMP VIEW customer_order AS
SELECT o.*
FROM public.orders o
WHERE o.id = (
    SELECT (result->>'order_id')::uuid
    FROM customer_checkout
);

-- 1. New checkout

SELECT is(
    (SELECT result->>'reused' FROM customer_checkout),
    'false',
    'Checkout is created'
);

-- 2-10. Customer and shipping details

SELECT is(
    (SELECT customer_email FROM customer_order),
    'customer@example.com',
    'Customer email is persisted'
);

SELECT is(
    (SELECT shipping_name FROM customer_order),
    'Test Customer',
    'Full customer name is persisted'
);

SELECT is(
    (SELECT shipping_phone FROM customer_order),
    '+34600000000',
    'Phone is persisted'
);

SELECT is(
    (SELECT shipping_address_line1 FROM customer_order),
    'Calle de prueba 10',
    'Address line 1 is persisted'
);

SELECT is(
    (SELECT shipping_address_line2 FROM customer_order),
    '2A',
    'Address line 2 is persisted'
);

SELECT is(
    (SELECT shipping_city FROM customer_order),
    'Madrid',
    'City is persisted'
);

SELECT is(
    (SELECT shipping_region FROM customer_order),
    'Madrid',
    'Province is persisted'
);

SELECT is(
    (SELECT shipping_postal_code FROM customer_order),
    '28001',
    'Postal code is persisted'
);

SELECT is(
    (SELECT shipping_country_code FROM customer_order),
    'ES',
    'Country is persisted'
);

-- 11. Total amount

SELECT is(
    (SELECT total_cents FROM customer_order),
    7544,
    'Order total remains correct'
);

-- 12. Stock reservation

SELECT is(
    (
        SELECT quantity
        FROM public.stock_reservations
        WHERE order_id = (SELECT id FROM customer_order)
          AND status = 'active'
    ),
    2,
    'Stock is reserved'
);

-- Retry the same checkout

CREATE TEMP TABLE customer_retry AS
SELECT public.create_idempotent_checkout_order(
    '00000000-0000-4000-8000-000000000001',
    2,
    repeat('a', 64),
    944,
    '00000000-0000-4000-8000-000000000010',
    repeat('b', 64),
    customer,
    address
) AS result
FROM customer_fixture;

-- 13. Reused checkout

SELECT is(
    (SELECT result->>'reused' FROM customer_retry),
    'true',
    'Existing checkout is reused'
);

-- 14. Same order

SELECT is(
    (SELECT result->>'order_id' FROM customer_retry),
    (SELECT result->>'order_id' FROM customer_checkout),
    'Retry returns the same order'
);

-- 15. No duplicate reservations

SELECT is(
    (
        SELECT count(*)
        FROM public.stock_reservations
        WHERE order_id = (SELECT id FROM customer_order)
    ),
    1::bigint,
    'Retry does not duplicate reservations'
);

-- 16. Modified request hash

SELECT throws_ok(
    $$
        SELECT public.create_idempotent_checkout_order(
            '00000000-0000-4000-8000-000000000001',
            2,
            repeat('a', 64),
            944,
            '00000000-0000-4000-8000-000000000010',
            repeat('c', 64),
            customer || '{"firstName":"Modified"}'::jsonb,
            address
        )
        FROM customer_fixture
    $$,
    'P0001',
    'Checkout attempt payload mismatch',
    'Modified checkout payload is rejected'
);

-- 17. Retry cannot overwrite persisted details,
-- even when supplied with the original hash

SELECT lives_ok(
    $$
        SELECT public.create_idempotent_checkout_order(
            '00000000-0000-4000-8000-000000000001',
            2,
            repeat('a', 64),
            944,
            '00000000-0000-4000-8000-000000000010',
            repeat('b', 64),
            customer || '{"firstName":"Modified"}'::jsonb,
            address
        )
        FROM customer_fixture
    $$,
    'Retry does not update customer details'
);

-- 18. Original name is preserved

SELECT is(
    (SELECT shipping_name FROM customer_order),
    'Test Customer',
    'Original customer name is preserved'
);

-- 19. Missing customer email

SELECT throws_ok(
    $$
        SELECT public.create_idempotent_checkout_order(
            '00000000-0000-4000-8000-000000000001',
            1,
            repeat('d', 64),
            472,
            '00000000-0000-4000-8000-000000000011',
            repeat('e', 64),
            customer - 'email',
            address
        )
        FROM customer_fixture
    $$,
    'P0001',
    'Invalid customer details',
    'Missing email is rejected'
);

-- 20. Missing shipping address

SELECT throws_ok(
    $$
        SELECT public.create_idempotent_checkout_order(
            '00000000-0000-4000-8000-000000000001',
            1,
            repeat('d', 64),
            472,
            '00000000-0000-4000-8000-000000000011',
            repeat('e', 64),
            customer,
            address - 'addressLine1'
        )
        FROM customer_fixture
    $$,
    'P0001',
    'Invalid shipping address',
    'Missing address is rejected'
);

-- 21. Unsupported country

SELECT throws_ok(
    $$
        SELECT public.create_idempotent_checkout_order(
            '00000000-0000-4000-8000-000000000001',
            1,
            repeat('d', 64),
            472,
            '00000000-0000-4000-8000-000000000011',
            repeat('e', 64),
            customer,
            address || '{"country":"FR"}'::jsonb
        )
        FROM customer_fixture
    $$,
    'P0001',
    'Invalid shipping address',
    'Unsupported country is rejected'
);

-- 22. Unsupported postal code

SELECT throws_ok(
    $$
        SELECT public.create_idempotent_checkout_order(
            '00000000-0000-4000-8000-000000000001',
            1,
            repeat('d', 64),
            472,
            '00000000-0000-4000-8000-000000000011',
            repeat('e', 64),
            customer,
            address || '{"postalCode":"38001"}'::jsonb
        )
        FROM customer_fixture
    $$,
    'P0001',
    'Invalid shipping address',
    'Non-mainland postal code is rejected'
);

-- 23. Invalid requests do not create orders

SELECT is(
    (
        SELECT count(*)
        FROM public.orders
        WHERE checkout_attempt_id =
            '00000000-0000-4000-8000-000000000011'
    ),
    0::bigint,
    'Invalid requests do not create orders'
);

-- 24. Invalid requests do not reserve stock

SELECT is(
    (
        SELECT COALESCE(sum(quantity), 0)
        FROM public.stock_reservations
        WHERE product_id =
            '00000000-0000-4000-8000-000000000001'
          AND status = 'active'
    ),
    2::bigint,
    'Invalid requests do not reserve additional stock'
);

-- 25. New checkout returns customer email

SELECT is(
    (
        SELECT result->>'customer_email'
        FROM customer_checkout
    ),
    'customer@example.com',
    'New checkout returns persisted customer email'
);

-- 26. Reused checkout returns customer email

SELECT is(
    (
        SELECT result->>'customer_email'
        FROM customer_retry
    ),
    'customer@example.com',
    'Reused checkout returns persisted customer email'
);

SELECT * FROM finish();

ROLLBACK;
