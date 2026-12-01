-- Register delivery attempts independently so a failed business transaction
-- remains observable and retryable. Only a verified webhook may call these RPCs.
CREATE FUNCTION public.register_stripe_event_attempt(p_event_id text, p_event_type text)
RETURNS void
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
    IF p_event_id IS NULL OR pg_catalog.btrim(p_event_id) = ''
        OR p_event_type NOT IN ('checkout.session.completed', 'checkout.session.expired')
        OR p_event_type IS NULL THEN
        RAISE EXCEPTION 'Invalid Stripe event';
    END IF;

    INSERT INTO public.stripe_events (id, type, attempts)
    VALUES (p_event_id, p_event_type, 1)
    ON CONFLICT (id) DO UPDATE
        SET attempts = public.stripe_events.attempts + 1
        WHERE public.stripe_events.type = EXCLUDED.type;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Stripe event type mismatch';
    END IF;
END;
$function$;

CREATE FUNCTION public.record_stripe_event_failure(p_event_id text)
RETURNS void
LANGUAGE sql
SET search_path TO ''
AS $function$
    UPDATE public.stripe_events
    SET processing_error = 'processing_failed'
    WHERE id = p_event_id AND processed_at IS NULL;
$function$;

-- The caller verifies the Stripe signature and retrieves the current session
-- and, for paid sessions, the corresponding succeeded PaymentIntent.
CREATE FUNCTION public.process_stripe_checkout_event(
    p_event_id text,
    p_event_type text,
    p_order_id uuid,
    p_session_id text,
    p_amount_total integer,
    p_currency text,
    p_action text,
    p_payment_intent_id text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
    v_event public.stripe_events%rowtype;
    v_order public.orders%rowtype;
    v_status text;
BEGIN
    IF p_event_id IS NULL OR p_event_type IS NULL OR p_order_id IS NULL
        OR p_session_id IS NULL OR pg_catalog.btrim(p_session_id) = ''
        OR p_amount_total IS NULL OR p_amount_total <= 0
        OR p_currency IS NULL OR p_action IS NULL
        OR p_action NOT IN ('paid', 'expired')
        OR (p_action = 'paid' AND
            (p_payment_intent_id IS NULL OR pg_catalog.btrim(p_payment_intent_id) = ''))
        OR (p_action = 'expired' AND p_event_type <> 'checkout.session.expired')
    THEN
        RAISE EXCEPTION 'Invalid Stripe checkout event';
    END IF;

    -- Locking the event serializes concurrent deliveries of the same event.
    SELECT * INTO v_event FROM public.stripe_events
    WHERE id = p_event_id FOR UPDATE;
    IF NOT FOUND OR v_event.type IS DISTINCT FROM p_event_type THEN
        RAISE EXCEPTION 'Stripe event not registered';
    END IF;
    IF v_event.processed_at IS NOT NULL THEN
        RETURN 'already_processed';
    END IF;

    SELECT * INTO v_order FROM public.orders
    WHERE id = p_order_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Order not found';
    END IF;
    IF v_order.stripe_checkout_session_id IS NOT NULL
        AND v_order.stripe_checkout_session_id <> p_session_id THEN
        RAISE EXCEPTION 'Stripe session mismatch';
    END IF;
    IF v_order.total_cents IS DISTINCT FROM p_amount_total
        OR v_order.currency IS DISTINCT FROM p_currency THEN
        RAISE EXCEPTION 'Stripe amount or currency mismatch';
    END IF;

    -- A verified event can recover a session whose initial DB attachment failed.
    IF v_order.stripe_checkout_session_id IS NULL THEN
        UPDATE public.orders SET stripe_checkout_session_id = p_session_id
        WHERE id = p_order_id;
    END IF;

    IF p_action = 'paid' THEN
        IF v_order.stripe_payment_intent_id IS NOT NULL
            AND v_order.stripe_payment_intent_id <> p_payment_intent_id THEN
            RAISE EXCEPTION 'Stripe payment intent mismatch';
        END IF;

        -- This locks stock and discount rows and returns pending_refund if a
        -- paid order was cancelled or its reservation cannot be consumed.
        v_status := public.consume_reservation(p_order_id);
        UPDATE public.orders SET stripe_payment_intent_id = p_payment_intent_id
        WHERE id = p_order_id;
    ELSE
        -- release_reservation is a no-op for paid or otherwise terminal orders.
        v_status := public.release_reservation(p_order_id);
    END IF;

    UPDATE public.stripe_events
    SET processed_at = pg_catalog.clock_timestamp(), processing_error = NULL
    WHERE id = p_event_id;
    RETURN v_status;
END;
$function$;

REVOKE ALL ON FUNCTION public.register_stripe_event_attempt(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_stripe_event_failure(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.process_stripe_checkout_event(text, text, uuid, text, integer, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_stripe_event_attempt(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_stripe_event_failure(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.process_stripe_checkout_event(text, text, uuid, text, integer, text, text, text) TO service_role;
