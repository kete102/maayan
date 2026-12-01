CREATE OR REPLACE FUNCTION public.create_idempotent_checkout_order(
    p_product_id uuid,
    p_quantity integer,
    p_access_token_hash text,
    p_shipping_cents integer,
    p_checkout_attempt_id uuid,
    p_checkout_request_hash text,
    p_discount_code text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
    v_order public.orders%rowtype;
    v_order_item public.order_items%rowtype;
    v_reservation public.stock_reservations%rowtype;
    v_result jsonb;
    v_order_id uuid;
    v_stripe_expires_at timestamptz;
BEGIN
    -- =====================================================
    -- Validate parameters
    -- =====================================================

    IF p_checkout_attempt_id IS NULL
        OR p_checkout_request_hash IS NULL
        OR p_checkout_request_hash !~ '^[a-f0-9]{64}$'
        OR p_access_token_hash IS NULL
        OR p_access_token_hash !~ '^[a-f0-9]{64}$'
        OR p_product_id IS NULL
        OR p_quantity IS NULL
        OR p_quantity NOT BETWEEN 1 AND 2
        OR p_shipping_cents IS NULL
        OR p_shipping_cents < 0
    THEN
        RAISE EXCEPTION 'Invalid checkout parameters';
    END IF;

    -- =====================================================
    -- Serialize concurrent checkout attempts
    -- =====================================================

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(
            'checkout:' || p_checkout_attempt_id::text,
            0
        )
    );

    -- =====================================================
    -- Retrieve existing checkout attempt
    -- =====================================================

    SELECT o.*
    INTO v_order
    FROM public.orders AS o
    WHERE o.checkout_attempt_id = p_checkout_attempt_id
    FOR UPDATE;

    IF FOUND THEN

        -- Validate order ownership
        IF v_order.access_token_hash
            IS DISTINCT FROM p_access_token_hash
        THEN
            RAISE EXCEPTION 'Invalid checkout credentials';
        END IF;

        -- Prevent reusing an attempt with different data
        IF v_order.checkout_request_hash
            IS DISTINCT FROM p_checkout_request_hash
        THEN
            RAISE EXCEPTION 'Checkout attempt payload mismatch';
        END IF;

        -- Only pending orders can resume checkout
        IF v_order.status <> 'pending_payment' THEN
            RAISE EXCEPTION 'Checkout attempt is no longer active';
        END IF;

        -- Retrieve original order item
        SELECT oi.*
        INTO STRICT v_order_item
        FROM public.order_items AS oi
        WHERE oi.order_id = v_order.id;

        -- Retrieve original stock reservation
        SELECT r.*
        INTO STRICT v_reservation
        FROM public.stock_reservations AS r
        WHERE r.order_id = v_order.id
            AND r.product_id = v_order_item.product_id
            AND r.status = 'active';

        -- Return original checkout information
        RETURN pg_catalog.jsonb_build_object(
            'order_id', v_order.id,
            'product_id', v_order_item.product_id,
            'product_name', v_order_item.product_name,
            'quantity', v_order_item.quantity,
            'unit_price_cents', v_order_item.unit_price_cents,
            'subtotal_cents', v_order.subtotal_cents,
            'discount_cents', v_order.discount_cents,
            'shipping_cents', v_order.shipping_cents,
            'total_cents', v_order.total_cents,
            'currency', v_order.currency,
            'reservation_id', v_reservation.id,
            'expires_at', v_reservation.expires_at,
            'stripe_checkout_session_id',
                v_order.stripe_checkout_session_id,
            'stripe_session_expires_at',
                v_order.stripe_session_expires_at,
            'reused', true
        );
    END IF;

    -- =====================================================
    -- Create new checkout order
    -- =====================================================

    v_result := public.create_checkout_order(
        p_product_id,
        p_quantity,
        p_access_token_hash,
        p_shipping_cents,
        p_discount_code
    );

    v_order_id := (v_result->>'order_id')::uuid;

    -- =====================================================
    -- Generate stable Stripe expiration
    -- =====================================================

    v_stripe_expires_at :=
        pg_catalog.to_timestamp(
            pg_catalog.ceil(
                EXTRACT(EPOCH FROM pg_catalog.clock_timestamp())
            )::double precision
        ) + interval '31 minutes';

    -- =====================================================
    -- Persist idempotency information
    -- =====================================================

    UPDATE public.orders
    SET
        checkout_attempt_id = p_checkout_attempt_id,
        checkout_request_hash = p_checkout_request_hash,
        stripe_session_expires_at = v_stripe_expires_at
    WHERE id = v_order_id;

    -- =====================================================
    -- Return checkout information
    -- =====================================================

    RETURN v_result || pg_catalog.jsonb_build_object(
        'stripe_checkout_session_id', NULL::text,
        'stripe_session_expires_at', v_stripe_expires_at,
        'reused', false
    );
END;
$function$;

-- =========================================================
-- Permissions
-- =========================================================

REVOKE ALL ON FUNCTION public.create_idempotent_checkout_order(
    uuid,
    integer,
    text,
    integer,
    uuid,
    text,
    text
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.create_idempotent_checkout_order(
    uuid,
    integer,
    text,
    integer,
    uuid,
    text,
    text
) TO service_role;
