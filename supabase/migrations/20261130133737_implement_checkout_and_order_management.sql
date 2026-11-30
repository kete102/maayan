SET local check_function_bodies = off;

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON SEQUENCES FROM "anon";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON SEQUENCES FROM "authenticated";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON FUNCTIONS FROM "anon";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON FUNCTIONS FROM "authenticated";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON TABLES FROM "anon";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON TABLES FROM "authenticated";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" REVOKE ALL ON FUNCTIONS FROM PUBLIC;

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.stock_reservations ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.waitlist ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.stripe_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."orders"
  DROP CONSTRAINT "orders_check";

DROP FUNCTION "public"."reserve_stock"(uuid, uuid, integer, interval);

ALTER TABLE "public"."orders"
  ADD COLUMN "stripe_checkout_session_id" text;

ALTER TABLE "public"."orders"
  ADD COLUMN "discount_cents" integer NOT NULL DEFAULT 0;

ALTER TABLE "public"."orders"
  ADD COLUMN "discount_code" text;

ALTER TABLE "public"."orders"
  ADD COLUMN "paid_at" timestamp WITH time zone;

ALTER TABLE "public"."orders"
  ADD COLUMN "confirmation_email_sent_at" timestamp WITH time zone;

ALTER TABLE "public"."waitlist"
  ADD COLUMN "discount_code_used_at" timestamp WITH time zone;

ALTER TABLE "public"."waitlist"
  ADD COLUMN "discount_code_used_order_id" uuid;

ALTER TABLE "public"."waitlist"
  ADD COLUMN "discount_code_reserved_order_id" uuid;

ALTER TABLE "public"."waitlist"
  ADD COLUMN "discount_code_reserved_until" timestamp WITH time zone;

ALTER TABLE "public"."orders"
  ALTER COLUMN "customer_email" DROP NOT NULL;

ALTER TABLE "public"."orders"
  ALTER COLUMN "shipping_address_line1" DROP NOT NULL;

ALTER TABLE "public"."orders"
  ALTER COLUMN "shipping_city" DROP NOT NULL;

ALTER TABLE "public"."orders"
  ALTER COLUMN "shipping_country_code" DROP NOT NULL;

ALTER TABLE "public"."orders"
  ALTER COLUMN "shipping_name" DROP NOT NULL;

ALTER TABLE "public"."orders"
  ALTER COLUMN "shipping_postal_code" DROP NOT NULL;

ALTER TABLE "public"."orders"
  ALTER COLUMN "shipping_region" DROP NOT NULL;

CREATE OR REPLACE FUNCTION public.consume_reservation (
  p_order_id uuid
)
  RETURNS text
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
DECLARE
    v_order public.orders%rowtype;
    v_item record;
    v_discount public.waitlist%rowtype;
    v_reserved_by_others bigint;
    v_all_available boolean := true;
    v_now timestamptz;
BEGIN
    -- Lock order
    SELECT o.*
    INTO v_order
    FROM public.orders AS o
    WHERE o.id = p_order_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Order not found';
    END IF;

    -- Idempotency
    IF v_order.status IN (
        'paid',
        'fulfilled',
        'refunded',
        'pending_refund'
    ) THEN
        RETURN v_order.status;
    END IF;

    -- Validate order status
    IF v_order.status NOT IN (
        'pending_payment',
        'payment_failed',
        'cancelled'
    ) THEN
        RAISE EXCEPTION 'Invalid order status';
    END IF;

    -- Validate order items
    IF NOT EXISTS (
        SELECT 1
        FROM public.order_items AS oi
        WHERE oi.order_id = p_order_id
    ) THEN
        RAISE EXCEPTION 'Order has no items';
    END IF;

    -- Lock products and validate reservations
    FOR v_item IN
        SELECT
            oi.product_id,
            oi.quantity,
            p.stock
        FROM public.order_items AS oi
        JOIN public.products AS p
            ON p.id = oi.product_id
        WHERE oi.order_id = p_order_id
        ORDER BY oi.product_id
        FOR UPDATE OF p
    LOOP
        -- Count all active reservations from other orders
        SELECT COALESCE(SUM(r.quantity), 0)
        INTO v_reserved_by_others
        FROM public.stock_reservations AS r
        WHERE r.product_id = v_item.product_id
            AND r.order_id <> p_order_id
            AND r.status = 'active';

        -- Validate available stock
        IF v_item.stock - v_reserved_by_others
            < v_item.quantity
        THEN
            v_all_available := false;
        END IF;

        -- Validate own reservation
        IF NOT EXISTS (
            SELECT 1
            FROM public.stock_reservations AS r
            WHERE r.order_id = p_order_id
                AND r.product_id = v_item.product_id
                AND r.quantity = v_item.quantity
                AND r.status = 'active'
        ) THEN
            v_all_available := false;
        END IF;
    END LOOP;

    -- Lock and validate discount reservation
    IF v_order.discount_code IS NOT NULL THEN
        SELECT w.*
        INTO v_discount
        FROM public.waitlist AS w
        WHERE w.discount_code = v_order.discount_code
        FOR UPDATE;

        IF NOT FOUND
            OR v_discount.discount_code_used_at IS NOT NULL
            OR v_discount.discount_code_reserved_order_id
                IS DISTINCT FROM p_order_id
            OR v_order.discount_cents <> 500
        THEN
            v_all_available := false;
        END IF;

    ELSIF v_order.discount_cents <> 0 THEN
        v_all_available := false;
    END IF;

    v_now := pg_catalog.clock_timestamp();

    -- Handle inconsistent or unavailable reservations
    IF NOT v_all_available
        OR v_order.status = 'cancelled'
    THEN
        UPDATE public.orders
        SET
            status = 'pending_refund',
            paid_at = COALESCE(paid_at, v_now)
        WHERE id = p_order_id;

        RETURN 'pending_refund';
    END IF;

    -- Deduct sold stock
    UPDATE public.products AS p
    SET stock = p.stock - oi.quantity
    FROM public.order_items AS oi
    WHERE oi.order_id = p_order_id
        AND oi.product_id = p.id;

    -- Consume stock reservations
    UPDATE public.stock_reservations
    SET status = 'consumed'
    WHERE order_id = p_order_id
        AND status = 'active';

    -- Consume discount code
    IF v_order.discount_code IS NOT NULL THEN
        UPDATE public.waitlist
        SET
            discount_code_used_at = v_now,
            discount_code_used_order_id = p_order_id,
            discount_code_reserved_order_id = NULL,
            discount_code_reserved_until = NULL
        WHERE id = v_discount.id;
    END IF;

    -- Confirm order
    UPDATE public.orders
    SET
        status = 'paid',
        paid_at = COALESCE(paid_at, v_now)
    WHERE id = p_order_id;

    RETURN 'paid';
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_checkout_order (
  p_product_id        uuid,
  p_quantity          integer,
  p_access_token_hash text,
  p_shipping_cents    integer,
  p_discount_code     text    DEFAULT NULL::text
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
DECLARE
    v_product public.products%rowtype;
    v_order_id uuid;
    v_reservation_id uuid;
    v_discount_code text;
    v_discount_cents integer := 0;
    v_subtotal_cents integer;
    v_total_cents integer;
    v_expires_at timestamptz;
BEGIN
    -- Validate parameters
    IF p_product_id IS NULL
        OR p_quantity IS NULL
        OR p_quantity <= 0
        OR p_access_token_hash IS NULL
        OR pg_catalog.btrim(p_access_token_hash) = ''
        OR p_shipping_cents IS NULL
        OR p_shipping_cents < 0
    THEN
        RAISE EXCEPTION 'Invalid checkout parameters';
    END IF;

    -- Normalize discount code
    v_discount_code := NULLIF(
        pg_catalog.btrim(p_discount_code),
        ''
    );

    -- Retrieve and lock product
    SELECT p.*
    INTO v_product
    FROM public.products AS p
    WHERE p.id = p_product_id
        AND p.active
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Product is unavailable';
    END IF;

    -- Calculate subtotal
    v_subtotal_cents :=
        v_product.price_cents * p_quantity;

    -- Calculate discount
    IF v_discount_code IS NOT NULL THEN
        v_discount_cents := 500;
    END IF;

    IF v_discount_cents > v_subtotal_cents THEN
        RAISE EXCEPTION 'Invalid discount amount';
    END IF;

    -- Calculate total
    v_total_cents :=
        v_subtotal_cents
        - v_discount_cents
        + p_shipping_cents;

    IF v_total_cents <= 0 THEN
        RAISE EXCEPTION 'Invalid order total';
    END IF;

    -- Create order
    INSERT INTO public.orders (
        access_token_hash,
        status,
        subtotal_cents,
        discount_cents,
        discount_code,
        shipping_cents,
        total_cents,
        currency
    )
    VALUES (
        p_access_token_hash,
        'pending_payment',
        v_subtotal_cents,
        v_discount_cents,
        v_discount_code,
        p_shipping_cents,
        v_total_cents,
        'eur'
    )
    RETURNING id INTO v_order_id;

    -- Create order item
    INSERT INTO public.order_items (
        order_id,
        product_id,
        product_name,
        unit_price_cents,
        quantity
    )
    VALUES (
        v_order_id,
        v_product.id,
        v_product.name,
        v_product.price_cents,
        p_quantity
    );

    -- Reserve stock
    v_reservation_id := public.reserve_stock(
        v_order_id,
        v_product.id,
        p_quantity,
        interval '30 minutes'
    );

    -- Reserve discount code
    IF v_discount_code IS NOT NULL THEN
        PERFORM public.reserve_discount_code(
            v_order_id,
            v_discount_code,
            interval '30 minutes'
        );
    END IF;

    -- Retrieve reservation expiration
    SELECT r.expires_at
    INTO v_expires_at
    FROM public.stock_reservations AS r
    WHERE r.id = v_reservation_id;

    -- Return checkout information
    RETURN pg_catalog.jsonb_build_object(
        'order_id', v_order_id,
        'product_id', v_product.id,
        'product_name', v_product.name,
        'quantity', p_quantity,
        'unit_price_cents', v_product.price_cents,
        'subtotal_cents', v_subtotal_cents,
        'discount_cents', v_discount_cents,
        'shipping_cents', p_shipping_cents,
        'total_cents', v_total_cents,
        'currency', 'eur',
        'reservation_id', v_reservation_id,
        'expires_at', v_expires_at
    );
END;
$function$;

REVOKE ALL ON FUNCTION "public"."create_checkout_order"(uuid, integer, text, integer, text) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.release_reservation (
  p_order_id uuid
)
  RETURNS text
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
DECLARE
    v_order_status text;
BEGIN
    -- Validate parameters
    IF p_order_id IS NULL THEN
        RAISE EXCEPTION 'Invalid order ID';
    END IF;

    -- Lock order
    SELECT o.status
    INTO v_order_status
    FROM public.orders AS o
    WHERE o.id = p_order_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Order not found';
    END IF;

    -- Idempotency and protection of paid orders
    IF v_order_status NOT IN (
        'pending_payment',
        'payment_failed'
    ) THEN
        RETURN v_order_status;
    END IF;

    -- Lock products in a consistent order
    PERFORM p.id
    FROM public.products AS p
    JOIN public.order_items AS oi
        ON oi.product_id = p.id
    WHERE oi.order_id = p_order_id
    ORDER BY p.id
    FOR UPDATE OF p;

    -- Release stock reservations
    UPDATE public.stock_reservations
    SET status = 'released'
    WHERE order_id = p_order_id
        AND status = 'active';

    -- Release discount reservation
    UPDATE public.waitlist
    SET
        discount_code_reserved_order_id = NULL,
        discount_code_reserved_until = NULL
    WHERE discount_code_reserved_order_id = p_order_id
        AND discount_code_used_at IS NULL;

    -- Cancel order
    UPDATE public.orders
    SET status = 'cancelled'
    WHERE id = p_order_id;

    RETURN 'cancelled';
END;
$function$;

CREATE OR REPLACE FUNCTION public.reserve_discount_code (
  p_order_id uuid,
  p_code     text,
  p_ttl      interval DEFAULT '00:30:00'::interval
)
  RETURNS integer
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
DECLARE
    v_order public.orders%rowtype;
    v_discount public.waitlist%rowtype;
    v_now timestamptz;
    v_amount constant integer := 500;
BEGIN
    -- Validate parameters
    IF p_order_id IS NULL
        OR p_code IS NULL
        OR pg_catalog.btrim(p_code) = ''
        OR p_ttl IS NULL
        OR p_ttl <= interval '0'
        OR p_ttl > interval '1 day'
    THEN
        RAISE EXCEPTION 'Invalid discount reservation parameters';
    END IF;

    -- Lock and validate order
    SELECT o.*
    INTO v_order
    FROM public.orders AS o
    WHERE o.id = p_order_id
    FOR UPDATE;

    IF NOT FOUND OR v_order.status <> 'pending_payment' THEN
        RAISE EXCEPTION 'Order is not pending payment';
    END IF;

    -- Validate order discount
    IF v_order.discount_code IS DISTINCT FROM
        pg_catalog.btrim(p_code)
        OR v_order.discount_cents IS DISTINCT FROM v_amount
        OR v_order.subtotal_cents < v_amount
    THEN
        RAISE EXCEPTION 'Invalid order discount';
    END IF;

    -- Lock discount code
    SELECT w.*
    INTO v_discount
    FROM public.waitlist AS w
    WHERE w.discount_code = pg_catalog.btrim(p_code)
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Invalid discount code';
    END IF;

    v_now := pg_catalog.clock_timestamp();

    -- Check whether the code has already been used
    IF v_discount.discount_code_used_at IS NOT NULL THEN
        RAISE EXCEPTION 'Discount code already used';
    END IF;

    -- Handle existing reservations
    IF v_discount.discount_code_reserved_order_id IS NOT NULL THEN

        -- Idempotent retry
        IF v_discount.discount_code_reserved_order_id = p_order_id THEN
            RETURN v_amount;
        END IF;

        RAISE EXCEPTION 'Discount code already reserved';
    END IF;

    -- Validate expiration
    IF v_discount.discount_code_expires_at IS NULL
        OR v_discount.discount_code_expires_at <= v_now
    THEN
        RAISE EXCEPTION 'Discount code expired';
    END IF;

    -- Reserve discount code
    UPDATE public.waitlist
    SET
        discount_code_reserved_order_id = p_order_id,
        discount_code_reserved_until = v_now + p_ttl
    WHERE id = v_discount.id;

    RETURN v_amount;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."reserve_discount_code"(uuid, text, interval) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.reserve_stock (
  p_order_id   uuid,
  p_product_id uuid,
  p_quantity   integer,
  p_ttl        interval DEFAULT '00:30:00'::interval
)
  RETURNS uuid
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
DECLARE
    v_order_status text;
    v_order_quantity integer;
    v_stock integer;
    v_reserved integer;
    v_existing public.stock_reservations%rowtype;
    v_reservation_id uuid;
    v_now timestamptz;
BEGIN
    -- Validate parameters
    IF p_order_id IS NULL
        OR p_product_id IS NULL
        OR p_quantity IS NULL
        OR p_quantity <= 0
        OR p_ttl IS NULL
        OR p_ttl <= interval '0'
        OR p_ttl > interval '1 day'
    THEN
        RAISE EXCEPTION 'Invalid stock reservation parameters';
    END IF;

    -- Lock and validate order
    SELECT o.status
    INTO v_order_status
    FROM public.orders AS o
    WHERE o.id = p_order_id
    FOR UPDATE;

    IF NOT FOUND OR v_order_status <> 'pending_payment' THEN
        RAISE EXCEPTION 'Stock can only be reserved for a pending order';
    END IF;

    -- Validate order item quantity
    SELECT oi.quantity
    INTO v_order_quantity
    FROM public.order_items AS oi
    WHERE oi.order_id = p_order_id
        AND oi.product_id = p_product_id;

    IF NOT FOUND OR v_order_quantity <> p_quantity THEN
        RAISE EXCEPTION 'Reservation quantity must match the order item';
    END IF;

    -- Lock product
    SELECT p.stock
    INTO v_stock
    FROM public.products AS p
    WHERE p.id = p_product_id
        AND p.active
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Product is unavailable';
    END IF;

    -- Check existing reservation
    SELECT r.*
    INTO v_existing
    FROM public.stock_reservations AS r
    WHERE r.order_id = p_order_id
        AND r.product_id = p_product_id
    FOR UPDATE;

    v_now := pg_catalog.clock_timestamp();

    IF FOUND THEN
        IF v_existing.status = 'active'
            AND v_existing.quantity = p_quantity
        THEN
            RETURN v_existing.id;
        END IF;

        RAISE EXCEPTION 'Order already has an incompatible reservation';
    END IF;

    -- Count all active reservations
    SELECT COALESCE(SUM(r.quantity), 0)::integer
    INTO v_reserved
    FROM public.stock_reservations AS r
    WHERE r.product_id = p_product_id
        AND r.status = 'active';

    -- Validate available stock
    IF v_stock - v_reserved < p_quantity THEN
        RAISE EXCEPTION 'Insufficient stock';
    END IF;

    -- Create reservation
    INSERT INTO public.stock_reservations (
        order_id,
        product_id,
        quantity,
        expires_at
    )
    VALUES (
        p_order_id,
        p_product_id,
        p_quantity,
        v_now + p_ttl
    )
    RETURNING id INTO v_reservation_id;

    RETURN v_reservation_id;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."reserve_stock"(uuid, uuid, integer, interval) FROM PUBLIC, "anon", "authenticated";

ALTER TABLE "public"."orders"
  ADD CONSTRAINT "orders_discount_cents_check" CHECK (((discount_cents >= 0) AND (discount_cents <= subtotal_cents)));

ALTER TABLE "public"."orders"
  ADD CONSTRAINT "orders_stripe_checkout_session_id_key" UNIQUE (stripe_checkout_session_id);

ALTER TABLE "public"."orders"
  ADD CONSTRAINT "orders_total_cents_check" CHECK (((total_cents > 0) AND (total_cents = ((subtotal_cents - discount_cents) + shipping_cents))));

ALTER TABLE "public"."waitlist"
  ADD CONSTRAINT "waitlist_discount_exclusivity_check" CHECK (((discount_code_used_order_id IS NULL) OR (discount_code_reserved_order_id IS NULL)));

ALTER TABLE "public"."waitlist"
  ADD CONSTRAINT "waitlist_discount_exists_check" CHECK (((discount_code IS NOT NULL) OR ((discount_code_used_order_id IS NULL) AND (discount_code_reserved_order_id IS NULL))));

ALTER TABLE "public"."waitlist"
  ADD CONSTRAINT "waitlist_discount_reservation_check" CHECK (((discount_code_reserved_order_id IS NULL) = (discount_code_reserved_until IS NULL)));

ALTER TABLE "public"."waitlist"
  ADD CONSTRAINT "waitlist_discount_reserved_order_fkey" FOREIGN KEY (discount_code_reserved_order_id) REFERENCES public.orders(id) ON DELETE RESTRICT;

ALTER TABLE "public"."waitlist"
  ADD CONSTRAINT "waitlist_discount_usage_check" CHECK (((discount_code_used_order_id IS NULL) = (discount_code_used_at IS NULL)));

ALTER TABLE "public"."waitlist"
  ADD CONSTRAINT "waitlist_discount_used_order_fkey" FOREIGN KEY (discount_code_used_order_id) REFERENCES public.orders(id) ON DELETE RESTRICT;

CREATE TRIGGER products_set_updated_at
  BEFORE UPDATE ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

REVOKE ALL ON FUNCTION "public"."create_checkout_order"(uuid, integer, text, integer, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."create_checkout_order"(uuid, integer, text, integer, text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."create_checkout_order"(uuid, integer, text, integer, text) TO "service_role";

REVOKE ALL ON FUNCTION "public"."reserve_discount_code"(uuid, text, interval) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."reserve_discount_code"(uuid, text, interval) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."reserve_discount_code"(uuid, text, interval) TO "service_role";

REVOKE ALL ON FUNCTION "public"."reserve_stock"(uuid, uuid, integer, interval) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."reserve_stock"(uuid, uuid, integer, interval) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."reserve_stock"(uuid, uuid, integer, interval) TO "service_role";

REVOKE ALL ON FUNCTION public.consume_reservation(uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.consume_reservation(uuid)
TO service_role;

REVOKE ALL ON FUNCTION public.release_reservation(uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.release_reservation(uuid)
TO service_role;
