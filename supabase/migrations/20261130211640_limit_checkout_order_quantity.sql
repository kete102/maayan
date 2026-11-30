CREATE OR REPLACE FUNCTION public.create_checkout_order(
    p_product_id uuid,
    p_quantity integer,
    p_access_token_hash text,
    p_shipping_cents integer,
    p_discount_code text DEFAULT NULL::text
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
        OR p_quantity NOT BETWEEN 1 AND 2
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
