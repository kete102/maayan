-- Durable notifications are created in the same transaction that marks an
-- order paid. Snapshot and prepared payload are removed after provider success.
CREATE TABLE public.order_notification_outbox (
    id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
    kind text NOT NULL CHECK (kind IN ('customer_confirmation', 'internal_notification')),
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'needs_review')),
    snapshot jsonb,
    payload jsonb,
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    first_send_at timestamptz,
    next_attempt_at timestamptz NOT NULL DEFAULT now(),
    claim_token uuid,
    claim_until timestamptz,
    provider_id text,
    sent_at timestamptz,
    last_error text CHECK (last_error IS NULL OR last_error IN ('temporary_error', 'invalid_data', 'provider_rejected', 'idempotency_window_expired')),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (order_id, kind),
    CHECK ((claim_token IS NULL) = (claim_until IS NULL)),
    CHECK ((status = 'sent') = (sent_at IS NOT NULL)),
    CHECK (status <> 'sent' OR (provider_id IS NOT NULL AND snapshot IS NULL AND payload IS NULL))
);

ALTER TABLE public.order_notification_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.order_notification_outbox FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.order_notification_outbox TO service_role;
CREATE INDEX order_notification_outbox_queue_idx
    ON public.order_notification_outbox (next_attempt_at, created_at, id)
    WHERE status = 'pending';

CREATE FUNCTION public.enqueue_paid_order_notifications()
RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $function$
DECLARE v_snapshot jsonb;
BEGIN
    IF NEW.status <> 'paid' OR OLD.status = 'paid' THEN RETURN NEW; END IF;

    v_snapshot := pg_catalog.jsonb_build_object(
        'orderId', NEW.id, 'customerEmail', NEW.customer_email,
        'customerName', NEW.shipping_name, 'phone', NEW.shipping_phone,
        'address', pg_catalog.jsonb_build_object(
            'line1', NEW.shipping_address_line1, 'line2', NEW.shipping_address_line2,
            'city', NEW.shipping_city, 'province', NEW.shipping_region,
            'postalCode', NEW.shipping_postal_code, 'country', NEW.shipping_country_code
        ),
        'items', COALESCE((SELECT pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object('name', i.product_name, 'quantity', i.quantity, 'unitPriceCents', i.unit_price_cents)
            ORDER BY i.product_id
        ) FROM public.order_items i WHERE i.order_id = NEW.id), '[]'::jsonb),
        'subtotalCents', NEW.subtotal_cents, 'discountCents', NEW.discount_cents,
        'shippingCents', NEW.shipping_cents, 'totalCents', NEW.total_cents,
        'currency', NEW.currency
    );

    INSERT INTO public.order_notification_outbox (order_id, kind, snapshot)
    VALUES (NEW.id, 'customer_confirmation', v_snapshot),
           (NEW.id, 'internal_notification', v_snapshot)
    ON CONFLICT (order_id, kind) DO NOTHING;
    RETURN NEW;
END;
$function$;

CREATE TRIGGER enqueue_paid_order_notifications
AFTER UPDATE OF status ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.enqueue_paid_order_notifications();

CREATE FUNCTION public.claim_order_notifications(p_token uuid, p_limit integer DEFAULT 5)
RETURNS TABLE(notification_id uuid, kind text, snapshot jsonb, payload jsonb, status text)
LANGUAGE plpgsql SET search_path TO '' AS $function$
BEGIN
    IF p_token IS NULL OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 10 THEN
        RAISE EXCEPTION 'Invalid notification claim';
    END IF;
    RETURN QUERY
    WITH candidates AS (
        SELECT n.id FROM public.order_notification_outbox n
        WHERE n.status = 'pending' AND n.next_attempt_at <= pg_catalog.now()
          AND (n.claim_until IS NULL OR n.claim_until <= pg_catalog.now())
        ORDER BY n.next_attempt_at, n.created_at, n.id
        FOR UPDATE SKIP LOCKED LIMIT p_limit
    )
    UPDATE public.order_notification_outbox n
    SET status = CASE WHEN n.first_send_at <= pg_catalog.now() - interval '23 hours' THEN 'needs_review' ELSE 'pending' END,
        last_error = CASE WHEN n.first_send_at <= pg_catalog.now() - interval '23 hours' THEN 'idempotency_window_expired' ELSE n.last_error END,
        claim_token = CASE WHEN n.first_send_at <= pg_catalog.now() - interval '23 hours' THEN NULL ELSE p_token END,
        claim_until = CASE WHEN n.first_send_at <= pg_catalog.now() - interval '23 hours' THEN NULL ELSE pg_catalog.now() + interval '2 minutes' END
    FROM candidates c WHERE n.id = c.id
    RETURNING n.id, n.kind, n.snapshot, n.payload, n.status;
END;
$function$;

-- Persist the exact provider payload once. Reclaimed jobs always return the
-- original payload, even if a template or environment variable changes.
CREATE FUNCTION public.prepare_order_notification(p_id uuid, p_token uuid, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO '' AS $function$
DECLARE v_payload jsonb;
BEGIN
    IF p_id IS NULL OR p_token IS NULL OR pg_catalog.jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Invalid notification payload';
    END IF;
    UPDATE public.order_notification_outbox
    SET payload = COALESCE(payload, p_payload)
    WHERE id = p_id AND status = 'pending' AND claim_token = p_token AND claim_until > pg_catalog.now()
    RETURNING payload INTO v_payload;
    RETURN v_payload;
END;
$function$;

-- This commits before the network call, so a crash after provider acceptance
-- can be retried with the identical payload and idempotency key.
CREATE FUNCTION public.start_order_notification_send(p_id uuid, p_token uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO '' AS $function$
DECLARE v_payload jsonb;
BEGIN
    UPDATE public.order_notification_outbox
    SET first_send_at = COALESCE(first_send_at, pg_catalog.clock_timestamp()), attempts = attempts + 1
    WHERE id = p_id AND status = 'pending' AND claim_token = p_token
      AND claim_until > pg_catalog.now() AND payload IS NOT NULL
      AND (first_send_at IS NULL OR first_send_at > pg_catalog.now() - interval '23 hours')
    RETURNING payload INTO v_payload;
    RETURN v_payload;
END;
$function$;

CREATE FUNCTION public.finish_order_notification(p_id uuid, p_token uuid, p_outcome text, p_provider_id text DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SET search_path TO '' AS $function$
DECLARE v_order_id uuid; v_kind text;
BEGIN
    IF p_id IS NULL OR p_token IS NULL OR p_outcome IS NULL
        OR p_outcome NOT IN ('sent', 'retry', 'invalid_data', 'provider_rejected')
        OR (p_outcome = 'sent' AND (p_provider_id IS NULL OR pg_catalog.btrim(p_provider_id) = '')) THEN
        RAISE EXCEPTION 'Invalid notification outcome';
    END IF;
    UPDATE public.order_notification_outbox
    SET status = CASE WHEN p_outcome = 'sent' THEN 'sent' WHEN p_outcome = 'retry' THEN 'pending' ELSE 'needs_review' END,
        last_error = CASE WHEN p_outcome = 'sent' THEN NULL WHEN p_outcome = 'retry' THEN 'temporary_error' ELSE p_outcome END,
        claim_token = NULL, claim_until = NULL,
        next_attempt_at = pg_catalog.now() + interval '5 minutes',
        provider_id = CASE WHEN p_outcome = 'sent' THEN p_provider_id ELSE provider_id END,
        sent_at = CASE WHEN p_outcome = 'sent' THEN pg_catalog.clock_timestamp() ELSE NULL END,
        snapshot = CASE WHEN p_outcome = 'sent' THEN NULL ELSE snapshot END,
        payload = CASE WHEN p_outcome = 'sent' THEN NULL ELSE payload END
    WHERE id = p_id AND status = 'pending' AND claim_token = p_token
      AND (p_outcome <> 'sent' OR first_send_at IS NOT NULL)
    RETURNING order_id, kind INTO v_order_id, v_kind;
    IF NOT FOUND THEN RETURN false; END IF;

    IF p_outcome = 'sent' AND v_kind = 'customer_confirmation' THEN
        UPDATE public.orders SET confirmation_email_sent_at = COALESCE(confirmation_email_sent_at, pg_catalog.clock_timestamp())
        WHERE id = v_order_id;
    END IF;
    RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.enqueue_paid_order_notifications() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_order_notifications(uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prepare_order_notification(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.start_order_notification_send(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.finish_order_notification(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_order_notifications(uuid, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.prepare_order_notification(uuid, uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.start_order_notification_send(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.finish_order_notification(uuid, uuid, text, text) TO service_role;
