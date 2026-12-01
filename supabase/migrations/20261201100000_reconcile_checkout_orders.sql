-- A lease bounds concurrent reconcilers without holding a database transaction
-- open while contacting Stripe. Issues contain only operational codes, not PII.
ALTER TABLE public.orders
    ADD COLUMN reconciliation_after timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN reconciliation_claim_token uuid,
    ADD COLUMN reconciliation_claim_until timestamptz,
    ADD COLUMN reconciliation_issue text,
    ADD CONSTRAINT orders_reconciliation_claim_check CHECK (
        (reconciliation_claim_token IS NULL) = (reconciliation_claim_until IS NULL)
    );

CREATE INDEX orders_reconciliation_queue_idx
    ON public.orders (reconciliation_after, created_at, id)
    WHERE status IN ('pending_payment', 'payment_failed');

-- Shared, transaction-scoped order transition for verified Stripe state.
-- It is only callable by the service role; callers must verify Stripe first.
CREATE FUNCTION public.apply_verified_stripe_checkout(
    p_order_id uuid, p_session_id text, p_amount_total integer,
    p_currency text, p_action text, p_payment_intent_id text DEFAULT NULL
)
RETURNS text LANGUAGE plpgsql SET search_path TO '' AS $function$
DECLARE
    v_order public.orders%rowtype;
    v_status text;
BEGIN
    IF p_order_id IS NULL OR p_session_id IS NULL OR pg_catalog.btrim(p_session_id) = ''
        OR p_amount_total IS NULL OR p_amount_total <= 0 OR p_currency IS NULL
        OR p_action IS NULL OR p_action NOT IN ('paid', 'expired')
        OR (p_action = 'paid' AND (p_payment_intent_id IS NULL OR pg_catalog.btrim(p_payment_intent_id) = ''))
    THEN
        RAISE EXCEPTION 'Invalid Stripe checkout event';
    END IF;

    SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Order not found'; END IF;
    IF v_order.stripe_checkout_session_id IS NOT NULL
        AND v_order.stripe_checkout_session_id <> p_session_id THEN
        RAISE EXCEPTION 'Stripe session mismatch';
    END IF;
    IF v_order.total_cents IS DISTINCT FROM p_amount_total
        OR v_order.currency IS DISTINCT FROM p_currency THEN
        RAISE EXCEPTION 'Stripe amount or currency mismatch';
    END IF;

    IF v_order.stripe_checkout_session_id IS NULL THEN
        UPDATE public.orders SET stripe_checkout_session_id = p_session_id WHERE id = p_order_id;
    END IF;

    IF p_action = 'paid' THEN
        IF v_order.stripe_payment_intent_id IS NOT NULL
            AND v_order.stripe_payment_intent_id <> p_payment_intent_id THEN
            RAISE EXCEPTION 'Stripe payment intent mismatch';
        END IF;
        v_status := public.consume_reservation(p_order_id);
        UPDATE public.orders SET stripe_payment_intent_id = p_payment_intent_id WHERE id = p_order_id;
    ELSE
        v_status := public.release_reservation(p_order_id);
    END IF;
    RETURN v_status;
END;
$function$;

-- The event and the business transition still commit or roll back together.
CREATE OR REPLACE FUNCTION public.process_stripe_checkout_event(
    p_event_id text, p_event_type text, p_order_id uuid, p_session_id text,
    p_amount_total integer, p_currency text, p_action text,
    p_payment_intent_id text DEFAULT NULL
)
RETURNS text LANGUAGE plpgsql SET search_path TO '' AS $function$
DECLARE
    v_event public.stripe_events%rowtype;
    v_status text;
BEGIN
    IF p_event_id IS NULL OR p_event_type IS NULL OR p_order_id IS NULL
        OR p_session_id IS NULL OR pg_catalog.btrim(p_session_id) = ''
        OR p_amount_total IS NULL OR p_amount_total <= 0
        OR p_currency IS NULL OR p_action IS NULL
        OR p_action NOT IN ('paid', 'expired')
        OR (p_action = 'paid' AND
            (p_payment_intent_id IS NULL OR pg_catalog.btrim(p_payment_intent_id) = ''))
        OR (p_action = 'expired' AND p_event_type <> 'checkout.session.expired') THEN
        RAISE EXCEPTION 'Invalid Stripe checkout event';
    END IF;
    SELECT * INTO v_event FROM public.stripe_events WHERE id = p_event_id FOR UPDATE;
    IF NOT FOUND OR v_event.type IS DISTINCT FROM p_event_type THEN
        RAISE EXCEPTION 'Stripe event not registered';
    END IF;
    IF v_event.processed_at IS NOT NULL THEN RETURN 'already_processed'; END IF;

    v_status := public.apply_verified_stripe_checkout(
        p_order_id, p_session_id, p_amount_total, p_currency, p_action, p_payment_intent_id
    );
    UPDATE public.stripe_events
    SET processed_at = pg_catalog.clock_timestamp(), processing_error = NULL
    WHERE id = p_event_id;
    RETURN v_status;
END;
$function$;

CREATE FUNCTION public.claim_checkout_reconciliation(p_token uuid, p_limit integer DEFAULT 5)
RETURNS TABLE(order_id uuid, session_id text)
LANGUAGE plpgsql SET search_path TO '' AS $function$
BEGIN
    IF p_token IS NULL OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 10 THEN
        RAISE EXCEPTION 'Invalid reconciliation claim';
    END IF;
    RETURN QUERY
    WITH candidates AS (
        SELECT o.id FROM public.orders o
        WHERE o.status IN ('pending_payment', 'payment_failed')
          AND o.created_at <= pg_catalog.now() - interval '2 minutes'
          AND o.reconciliation_after <= pg_catalog.now()
          AND (o.reconciliation_claim_until IS NULL OR o.reconciliation_claim_until <= pg_catalog.now())
        ORDER BY o.reconciliation_after, o.created_at, o.id
        FOR UPDATE SKIP LOCKED LIMIT p_limit
    )
    UPDATE public.orders o
    SET reconciliation_claim_token = p_token,
        reconciliation_claim_until = pg_catalog.now() + interval '5 minutes'
    FROM candidates c WHERE o.id = c.id
    RETURNING o.id, o.stripe_checkout_session_id;
END;
$function$;

CREATE FUNCTION public.finish_checkout_reconciliation(p_order_id uuid, p_token uuid, p_outcome text)
RETURNS boolean LANGUAGE plpgsql SET search_path TO '' AS $function$
BEGIN
    IF p_order_id IS NULL OR p_token IS NULL OR p_outcome IS NULL
        OR p_outcome NOT IN ('resolved', 'session_open', 'payment_unconfirmed', 'missing_session', 'provider_error', 'inconsistent', 'pending_refund') THEN
        RAISE EXCEPTION 'Invalid reconciliation outcome';
    END IF;
    UPDATE public.orders
    SET reconciliation_claim_token = NULL,
        reconciliation_claim_until = NULL,
        reconciliation_issue = CASE WHEN p_outcome IN ('resolved', 'session_open') THEN NULL ELSE p_outcome END,
        reconciliation_after = pg_catalog.now() + CASE
            WHEN p_outcome IN ('missing_session', 'inconsistent', 'pending_refund') THEN interval '1 hour'
            ELSE interval '5 minutes'
        END
    WHERE id = p_order_id AND reconciliation_claim_token = p_token;
    RETURN FOUND;
END;
$function$;

REVOKE ALL ON FUNCTION public.apply_verified_stripe_checkout(uuid, text, integer, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_checkout_reconciliation(uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.finish_checkout_reconciliation(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_verified_stripe_checkout(uuid, text, integer, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_checkout_reconciliation(uuid, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.finish_checkout_reconciliation(uuid, uuid, text) TO service_role;
