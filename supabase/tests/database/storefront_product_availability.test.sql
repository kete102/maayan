BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path TO public, extensions;
SELECT plan(13);

CREATE TEMP TABLE storefront_fixture AS
SELECT gen_random_uuid() AS product_id, 'storefront-' || gen_random_uuid()::text AS slug;
INSERT INTO public.products (id, slug, name, short_description, description, price_cents, stock, active)
SELECT product_id, slug, 'Test Bible', 'Test', 'Test', 3300, 3, true FROM storefront_fixture;

SELECT ok(has_function_privilege('anon', 'public.get_storefront_product(text)', 'EXECUTE'), 'Anonymous visitors may read storefront availability');
SELECT ok(NOT has_table_privilege('anon', 'public.stock_reservations', 'SELECT'), 'Reservation records remain private');
SELECT is((SELECT stock FROM public.get_storefront_product((SELECT slug FROM storefront_fixture))), 3, 'Initial availability matches stock');
SELECT is((SELECT price_cents FROM public.get_storefront_product((SELECT slug FROM storefront_fixture))), 3300, 'Public product price is returned');
SELECT is((SELECT count(*) FROM public.get_storefront_product('missing-product')), 0::bigint, 'Unknown products are not returned');

CREATE TEMP TABLE storefront_order AS
SELECT (public.create_checkout_order(product_id, 2, repeat('a', 64), 472, NULL)->>'order_id')::uuid AS id FROM storefront_fixture;
SELECT is((SELECT stock FROM public.get_storefront_product((SELECT slug FROM storefront_fixture))), 1, 'Active reservations reduce available stock');
UPDATE public.stock_reservations SET expires_at = now() - interval '1 hour' WHERE order_id = (SELECT id FROM storefront_order);
SELECT is((SELECT stock FROM public.get_storefront_product((SELECT slug FROM storefront_fixture))), 1, 'Expired but active reservations still reduce available stock');
UPDATE public.products SET stock = 1 WHERE id = (SELECT product_id FROM storefront_fixture);
SELECT is((SELECT stock FROM public.get_storefront_product((SELECT slug FROM storefront_fixture))), 0, 'Available stock never becomes negative');
UPDATE public.products SET stock = 3 WHERE id = (SELECT product_id FROM storefront_fixture);
SELECT is(public.release_reservation((SELECT id FROM storefront_order)), 'cancelled', 'Fixture reservation can be released');
SELECT is((SELECT stock FROM public.get_storefront_product((SELECT slug FROM storefront_fixture))), 3, 'Released reservations no longer reduce available stock');
UPDATE public.products SET active = false WHERE id = (SELECT product_id FROM storefront_fixture);
SELECT is((SELECT count(*) FROM public.get_storefront_product((SELECT slug FROM storefront_fixture))), 0::bigint, 'Inactive products are not exposed');
SET LOCAL ROLE anon;
SELECT is((SELECT count(*) FROM public.get_storefront_product('missing-product')), 0::bigint, 'The public function executes as anon');
RESET ROLE;
SELECT ok(NOT has_table_privilege('anon', 'public.orders', 'SELECT'), 'Customer orders remain private');

SELECT * FROM finish();
ROLLBACK;
