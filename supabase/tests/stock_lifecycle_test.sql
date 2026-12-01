begin;
select plan(37);

select ok(
  not has_function_privilege('anon', 'public.consume_reservation(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.consume_reservation(uuid)', 'execute')
  and has_function_privilege('service_role', 'public.consume_reservation(uuid)', 'execute'),
  'only service_role can execute consume_reservation'
);

select ok(
  not has_function_privilege('anon', 'public.release_reservation(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.release_reservation(uuid)', 'execute')
  and has_function_privilege('service_role', 'public.release_reservation(uuid)', 'execute'),
  'only service_role can execute release_reservation'
);

select ok(
  not has_function_privilege('anon', 'public.reserve_stock(uuid,uuid,integer,interval)', 'execute')
  and not has_function_privilege('authenticated', 'public.reserve_stock(uuid,uuid,integer,interval)', 'execute')
  and has_function_privilege('service_role', 'public.reserve_stock(uuid,uuid,integer,interval)', 'execute'),
  'only service_role can execute reserve_stock'
);

select ok(
  (select proconfig @> array['search_path=""']
   from pg_proc where oid = 'public.consume_reservation(uuid)'::regprocedure)
  and (select proconfig @> array['search_path=""']
   from pg_proc where oid = 'public.release_reservation(uuid)'::regprocedure)
  and (select proconfig @> array['search_path=""']
   from pg_proc where oid = 'public.reserve_stock(uuid,uuid,integer,interval)'::regprocedure),
  'stock RPCs use an empty search_path'
);

select ok(
  (select pg_get_constraintdef(oid) like '%pending_refund%'
   from pg_constraint
   where conrelid = 'public.orders'::regclass and conname = 'orders_status_check'),
  'orders status check allows pending_refund'
);

insert into public.products (id, slug, name, short_description, description, price_cents, stock)
values
  ('30000000-0000-0000-0000-000000000000', 'lifecycle-c', 'Lifecycle C', 'Test product', 'Test product', 100, 5),
  ('30000000-0000-0000-0000-000000000001', 'lifecycle-a', 'Lifecycle A', 'Test product', 'Test product', 100, 5),
  ('30000000-0000-0000-0000-000000000002', 'lifecycle-b', 'Lifecycle B', 'Test product', 'Test product', 100, 4),
  ('30000000-0000-0000-0000-000000000003', 'lifecycle-empty', 'Lifecycle Empty', 'Test product', 'Test product', 100, 0);

insert into public.orders (
  id, access_token_hash, customer_email, subtotal_cents, total_cents,
  shipping_name, shipping_address_line1, shipping_city, shipping_region, shipping_postal_code
) values
  ('20000000-0000-0000-0000-000000000001', 'lifecycle-1', 'lifecycle@example.com', 200, 200, 'Test', 'Street 1', 'Madrid', 'Madrid', '28001'),
  ('20000000-0000-0000-0000-000000000002', 'lifecycle-2', 'lifecycle@example.com', 100, 100, 'Test', 'Street 1', 'Madrid', 'Madrid', '28001'),
  ('20000000-0000-0000-0000-000000000003', 'lifecycle-3', 'lifecycle@example.com', 100, 100, 'Test', 'Street 1', 'Madrid', 'Madrid', '28001'),
  ('20000000-0000-0000-0000-000000000004', 'lifecycle-4', 'lifecycle@example.com', 200, 200, 'Test', 'Street 1', 'Madrid', 'Madrid', '28001'),
  ('20000000-0000-0000-0000-000000000005', 'lifecycle-5', 'lifecycle@example.com', 100, 100, 'Test', 'Street 1', 'Madrid', 'Madrid', '28001'),
  ('20000000-0000-0000-0000-000000000006', 'lifecycle-6', 'lifecycle@example.com', 300, 300, 'Test', 'Street 1', 'Madrid', 'Madrid', '28001'),
  ('20000000-0000-0000-0000-000000000008', 'lifecycle-8', 'lifecycle@example.com', 100, 100, 'Test', 'Street 1', 'Madrid', 'Madrid', '28001');

insert into public.orders (
  id, access_token_hash, customer_email, status, subtotal_cents, total_cents,
  shipping_name, shipping_address_line1, shipping_city, shipping_region, shipping_postal_code
) values (
  '20000000-0000-0000-0000-000000000007', 'lifecycle-7', 'lifecycle@example.com', 'payment_failed',
  100, 100, 'Test', 'Street 1', 'Madrid', 'Madrid', '28001'
);

insert into public.order_items (order_id, product_id, product_name, unit_price_cents, quantity)
select '20000000-0000-0000-0000-000000000001'::uuid, id, name, 100, 2 from public.products where slug = 'lifecycle-a'
union all
select '20000000-0000-0000-0000-000000000002'::uuid, id, name, 100, 1 from public.products where slug = 'lifecycle-a'
union all
select '20000000-0000-0000-0000-000000000003'::uuid, id, name, 100, 1 from public.products where slug = 'lifecycle-b'
union all
select '20000000-0000-0000-0000-000000000004'::uuid, id, name, 100, 1 from public.products where slug = 'lifecycle-empty'
union all
select '20000000-0000-0000-0000-000000000004'::uuid, id, name, 100, 1 from public.products where slug = 'lifecycle-c'
union all
select '20000000-0000-0000-0000-000000000006'::uuid, id, name, 100, 1 from public.products where slug = 'lifecycle-a'
union all
select '20000000-0000-0000-0000-000000000006'::uuid, id, name, 100, 2 from public.products where slug = 'lifecycle-b';

insert into public.order_items (order_id, product_id, product_name, unit_price_cents, quantity)
select '20000000-0000-0000-0000-000000000007', id, name, 100, 1 from public.products where slug = 'lifecycle-a';

insert into public.order_items (order_id, product_id, product_name, unit_price_cents, quantity)
select '20000000-0000-0000-0000-000000000008', id, name, 100, 1 from public.products where slug = 'lifecycle-empty';

insert into public.stock_reservations (order_id, product_id, quantity, expires_at)
select '20000000-0000-0000-0000-000000000001', id, 2, now() + interval '15 minutes'
from public.products where slug = 'lifecycle-a';

insert into public.stock_reservations (order_id, product_id, quantity, expires_at)
select '20000000-0000-0000-0000-000000000002', id, 1, now() - interval '1 minute'
from public.products where slug = 'lifecycle-a';

insert into public.stock_reservations (order_id, product_id, quantity, status, expires_at)
select '20000000-0000-0000-0000-000000000003', id, 1, 'active', now() + interval '15 minutes'
from public.products where slug = 'lifecycle-b';

insert into public.stock_reservations (order_id, product_id, quantity, expires_at)
select '20000000-0000-0000-0000-000000000006', id, 1, now() + interval '15 minutes'
from public.products where slug = 'lifecycle-a';

insert into public.stock_reservations (order_id, product_id, quantity, status, expires_at)
select '20000000-0000-0000-0000-000000000004', id, 1, 'released', now() - interval '1 minute'
from public.products where slug = 'lifecycle-c';

insert into public.stock_reservations (order_id, product_id, quantity, expires_at)
select '20000000-0000-0000-0000-000000000007', id, 1, now() + interval '15 minutes'
from public.products where slug = 'lifecycle-a';

insert into public.stock_reservations (order_id, product_id, quantity, expires_at)
select '20000000-0000-0000-0000-000000000008', id, 1, now() - interval '1 minute'
from public.products where slug = 'lifecycle-empty';

set local role service_role;
select public.consume_reservation('20000000-0000-0000-0000-000000000001');
reset role;

select is(
  (select stock from public.products where slug = 'lifecycle-a'),
  3,
  'successful consumption decrements physical stock'
);
select is(
  (select status from public.stock_reservations where order_id = '20000000-0000-0000-0000-000000000001'),
  'consumed',
  'successful consumption marks the reservation consumed'
);

set local role service_role;
select public.consume_reservation('20000000-0000-0000-0000-000000000001');
reset role;
select is(
  (select stock from public.products where slug = 'lifecycle-a'),
  3,
  'retrying successful consumption does not decrement stock twice'
);

set local role service_role;
select public.consume_reservation('20000000-0000-0000-0000-000000000002');
reset role;
select is(
  (select stock from public.products where slug = 'lifecycle-a'),
  2,
  'expired reservation can be consumed when stock remains available'
);
select is(
  (select status from public.stock_reservations where order_id = '20000000-0000-0000-0000-000000000002'),
  'consumed',
  'expired reservation transitions to consumed'
);

-- Multi-item order with incomplete reservations.

set local role service_role;

select is(
  public.consume_reservation(
    '20000000-0000-0000-0000-000000000006'
  ),
  'pending_refund',
  'multi-item order with missing reservations requires a refund'
);

reset role;

select ok(
  (select stock from public.products
   where slug = 'lifecycle-a') = 2
  and
  (select stock from public.products
   where slug = 'lifecycle-b') = 4,
  'incomplete reservations must not cause partial stock consumption'
);

select ok(
  (
    select count(*)
    from public.stock_reservations
    where order_id = '20000000-0000-0000-0000-000000000006'
  ) = 1
  and exists (
    select 1
    from public.stock_reservations
    where order_id = '20000000-0000-0000-0000-000000000006'
      and status = 'active'
      and quantity = 1
  ),
  'failed consumption preserves the existing reservation without creating new ones'
);

set local role service_role;
select public.release_reservation('20000000-0000-0000-0000-000000000003');
reset role;
select is(
  (select status from public.orders where id = '20000000-0000-0000-0000-000000000003'),
  'cancelled',
  'explicit release cancels a pending order'
);
select is(
  (select status from public.stock_reservations where order_id = '20000000-0000-0000-0000-000000000003'),
  'released',
  'explicit release releases active reservations'
);

set local role service_role;
select public.release_reservation('20000000-0000-0000-0000-000000000003');
reset role;
select is(
  (select status from public.orders where id = '20000000-0000-0000-0000-000000000003'),
  'cancelled',
  'release retry is idempotent'
);

-- Late payment after explicit cancellation.

set local role service_role;

select public.consume_reservation(
  '20000000-0000-0000-0000-000000000003'
);

reset role;

select is(
  (
    select status
    from public.orders
    where id = '20000000-0000-0000-0000-000000000003'
  ),
  'pending_refund',
  'late payment after cancellation requires a refund'
);

select ok(
  (
    select status
    from public.stock_reservations
    where order_id = '20000000-0000-0000-0000-000000000003'
  ) = 'released'
  and
  (
    select stock
    from public.products
    where slug = 'lifecycle-b'
  ) = 4,
  'late payment preserves released reservations and physical stock'
);

set local role service_role;
select public.release_reservation('20000000-0000-0000-0000-000000000001');
reset role;
select is(
  (select status from public.stock_reservations where order_id = '20000000-0000-0000-0000-000000000001'),
  'consumed',
  'release never changes a consumed reservation'
);
select is(
  (select status from public.orders where id = '20000000-0000-0000-0000-000000000001'),
  'paid',
  'release does not overwrite a paid order'
);

set local role service_role;
select public.consume_reservation('20000000-0000-0000-0000-000000000004');
reset role;
select is(
  (select status from public.orders where id = '20000000-0000-0000-0000-000000000004'),
  'pending_refund',
  'insufficient stock marks the entire order pending_refund'
);
select is(
  (select stock from public.products where slug = 'lifecycle-c'),
  5,
  'insufficient stock leaves stock for other order items unchanged'
);
select is(
  (select status from public.stock_reservations
   where order_id = '20000000-0000-0000-0000-000000000004'),
  'released',
  'insufficient stock leaves the fulfillable item reservation unchanged'
);
select is(
  (select count(*)::integer from public.stock_reservations
   where order_id = '20000000-0000-0000-0000-000000000004'),
  1,
  'insufficient stock does not create reservations for any order item'
);

set local role service_role;
select public.consume_reservation('20000000-0000-0000-0000-000000000004');
reset role;
select is(
  (select status from public.orders where id = '20000000-0000-0000-0000-000000000004'),
  'pending_refund',
  'retry keeps pending_refund so the webhook can retry the refund'
);

set local role service_role;
select public.release_reservation('20000000-0000-0000-0000-000000000004');
reset role;
select is(
  (select status from public.orders where id = '20000000-0000-0000-0000-000000000004'),
  'pending_refund',
  'release does not overwrite pending_refund'
);

select is(
  (select status from public.orders where id = '20000000-0000-0000-0000-000000000007'),
  'payment_failed',
  'payment failure alone does not change order state'
);
select is(
  (select status from public.stock_reservations where order_id = '20000000-0000-0000-0000-000000000007'),
  'active',
  'payment failure alone does not release its reservation'
);

select is(
  (select status from public.orders where id = '20000000-0000-0000-0000-000000000007'),
  'payment_failed',
  'a retryable payment failure leaves the order retryable until explicit cancellation'
);
select is(
  (select status from public.stock_reservations where order_id = '20000000-0000-0000-0000-000000000007'),
  'active',
  'a retryable payment failure leaves its reservation active until explicit cancellation'
);

set local role service_role;
select public.release_reservation('20000000-0000-0000-0000-000000000007');
reset role;
select is(
  (select status from public.orders where id = '20000000-0000-0000-0000-000000000007'),
  'cancelled',
  'explicit cancellation after payment failure cancels the order'
);
select is(
  (select status from public.stock_reservations where order_id = '20000000-0000-0000-0000-000000000007'),
  'released',
  'explicit cancellation after payment failure releases its reservation'
);

insert into public.orders (
  id, access_token_hash, customer_email, subtotal_cents, total_cents,
  shipping_name, shipping_address_line1, shipping_city, shipping_region, shipping_postal_code
) values (
  '20000000-0000-0000-0000-000000000009', 'lifecycle-9', 'lifecycle@example.com', 100, 100,
  'Test', 'Street 1', 'Madrid', 'Madrid', '28001'
);
insert into public.order_items (order_id, product_id, product_name, unit_price_cents, quantity)
select '20000000-0000-0000-0000-000000000009', id, name, 100, 1
from public.products where slug = 'lifecycle-a';
insert into public.stock_reservations (order_id, product_id, quantity, expires_at)
select '20000000-0000-0000-0000-000000000009', id, 1, now() + interval '1 minute'
from public.products where slug = 'lifecycle-a';

set local role service_role;
select public.reserve_stock(
  '20000000-0000-0000-0000-000000000009',
  (select id from public.products where slug = 'lifecycle-a'),
  1,
  interval '20 minutes'
);
reset role;
select ok(
  (
    select
      expires_at = now() + interval '1 minute'
      and status = 'active'
    from public.stock_reservations
    where order_id = '20000000-0000-0000-0000-000000000009'
  ),
  'retrying an active reservation preserves its original expiry'
);

set local role service_role;
select public.consume_reservation('20000000-0000-0000-0000-000000000008');
reset role;
select is(
  (select status from public.orders where id = '20000000-0000-0000-0000-000000000008'),
  'pending_refund',
  'expired reservation with no available stock marks the order pending_refund'
);
select is(
  (select status from public.stock_reservations where order_id = '20000000-0000-0000-0000-000000000008'),
  'active',
  'failed consumption leaves an expired reservation unchanged'
);

set local role service_role;
select public.consume_reservation('20000000-0000-0000-0000-000000000004');
reset role;
select is(
  (select stock from public.products where slug = 'lifecycle-c'),
  5,
  'retrying insufficient consumption still leaves the earlier available item unchanged'
);

select throws_ok(
  $$select public.consume_reservation('20000000-0000-0000-0000-000000000005')$$,
  'P0001', 'Order has no items',
  'an order without items is rejected'
);

select * from finish();
rollback;
