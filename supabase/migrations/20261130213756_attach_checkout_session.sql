CREATE OR REPLACE FUNCTION public.attach_checkout_session(
    p_order_id uuid,
    p_session_id text,
    p_expires_at timestamptz
)
RETURNS void
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
    v_order public.orders%rowtype;
BEGIN
    -- Validate parameters
    IF p_order_id IS NULL
        OR p_session_id IS NULL
        OR pg_catalog.btrim(p_session_id) = ''
        OR p_expires_at IS NULL
    THEN
        RAISE EXCEPTION 'Invalid checkout session parameters';
    END IF;

    -- Retrieve and lock order
    SELECT o.*
    INTO v_order
    FROM public.orders AS o
    WHERE o.id = p_order_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Order not found';
    END IF;

    -- Ensure session idempotency
    IF v_order.stripe_checkout_session_id IS NOT NULL THEN
        IF v_order.stripe_checkout_session_id = p_session_id THEN
            RETURN;
        END IF;

        RAISE EXCEPTION 'Order already has a checkout session';
    END IF;

    -- Validate order status
    IF v_order.status <> 'pending_payment' THEN
        RAISE EXCEPTION 'Order is not pending payment';
    END IF;

    -- Validate expiration
    IF p_expires_at <= pg_catalog.now() THEN
        RAISE EXCEPTION 'Invalid checkout session expiration';
    END IF;

    -- Attach Stripe checkout session
    UPDATE public.orders
    SET stripe_checkout_session_id = p_session_id
    WHERE id = p_order_id;

    -- Synchronize stock reservation expiration
    UPDATE public.stock_reservations
    SET expires_at = p_expires_at
    WHERE order_id = p_order_id
        AND status = 'active';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Active stock reservation not found';
    END IF;

    -- Synchronize discount reservation expiration
    IF v_order.discount_code IS NOT NULL THEN
        UPDATE public.waitlist
        SET discount_code_reserved_until = p_expires_at
        WHERE discount_code = v_order.discount_code
            AND discount_code_reserved_order_id = p_order_id
            AND discount_code_used_at IS NULL;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Active discount reservation not found';
        END IF;
    END IF;
END;
$function$;

-- =========================================================
-- Permissions
-- =========================================================

REVOKE ALL ON FUNCTION public.attach_checkout_session(
    uuid,
    text,
    timestamptz
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.attach_checkout_session(
    uuid,
    text,
    timestamptz
) TO service_role;
