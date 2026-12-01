-- Optional handwritten dedication requested at checkout. It is free, so it
-- never affects pricing; it is stored on the order and copied into the
-- notification snapshot so the order can be prepared.
ALTER TABLE public.orders
    ADD COLUMN dedication text
    CONSTRAINT orders_dedication_check CHECK (
        dedication IS NULL
        OR (
            pg_catalog.btrim(dedication) <> ''
            AND pg_catalog.char_length(dedication) <= 300
        )
    );

-- The signature changes, so the previous overload must go. Keeping both would
-- make named-argument RPC calls ambiguous.
DROP FUNCTION public.create_idempotent_checkout_order(
    uuid, integer, text, integer,
    uuid, text, jsonb, jsonb, text
);

CREATE FUNCTION public.create_idempotent_checkout_order(
    p_product_id uuid,
    p_quantity integer,
    p_access_token_hash text,
    p_shipping_cents integer,
    p_checkout_attempt_id uuid,
    p_checkout_request_hash text,
    p_customer jsonb,
    p_shipping_address jsonb,
    p_discount_code text DEFAULT NULL,
    p_dedication text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
    v_result jsonb;
    v_order_id uuid;
BEGIN
    -- Validate required customer details
    IF p_customer IS NULL
        OR pg_catalog.jsonb_typeof(p_customer)
            IS DISTINCT FROM 'object'
        OR NULLIF(pg_catalog.btrim(
            p_customer->>'firstName'
        ), '') IS NULL
        OR NULLIF(pg_catalog.btrim(
            p_customer->>'lastName'
        ), '') IS NULL
        OR NULLIF(pg_catalog.btrim(
            p_customer->>'email'
        ), '') IS NULL
        OR NULLIF(pg_catalog.btrim(
            p_customer->>'phone'
        ), '') IS NULL
    THEN
        RAISE EXCEPTION 'Invalid customer details';
    END IF;

    -- Validate required shipping details
    IF p_shipping_address IS NULL
        OR pg_catalog.jsonb_typeof(p_shipping_address)
            IS DISTINCT FROM 'object'
        OR NULLIF(pg_catalog.btrim(
            p_shipping_address->>'addressLine1'
        ), '') IS NULL
        OR NULLIF(pg_catalog.btrim(
            p_shipping_address->>'city'
        ), '') IS NULL
        OR NULLIF(pg_catalog.btrim(
            p_shipping_address->>'province'
        ), '') IS NULL
        OR (p_shipping_address->>'country')
            IS DISTINCT FROM 'ES'
        OR NOT COALESCE(
            (p_shipping_address->>'postalCode')
                ~ '^(0[1-9]|[1-4][0-9]|5[0-2])[0-9]{3}$',
            false
        )
        OR pg_catalog.left(
            p_shipping_address->>'postalCode', 2
        ) IN ('07', '35', '38', '51', '52')
    THEN
        RAISE EXCEPTION 'Invalid shipping address';
    END IF;

    IF p_dedication IS NOT NULL
        AND (
            pg_catalog.btrim(p_dedication) = ''
            OR pg_catalog.char_length(p_dedication) > 300
        )
    THEN
        RAISE EXCEPTION 'Invalid dedication';
    END IF;

    -- Create or recover the order
    v_result := public.create_idempotent_checkout_order(
        p_product_id,
        p_quantity,
        p_access_token_hash,
        p_shipping_cents,
        p_checkout_attempt_id,
        p_checkout_request_hash,
        p_discount_code
    );

    v_order_id := (v_result->>'order_id')::uuid;

    -- Never overwrite customer details on retries
    IF (v_result->>'reused')::boolean THEN
        RETURN v_result || pg_catalog.jsonb_build_object(
            'customer_email',
            (
                SELECT o.customer_email
                FROM public.orders o
                WHERE o.id = v_order_id
            )
        );
    END IF;

    -- Persist customer, shipping and dedication details
    UPDATE public.orders
    SET
        customer_email =
            p_customer->>'email',

        shipping_name = pg_catalog.concat_ws(
            ' ',
            pg_catalog.btrim(p_customer->>'firstName'),
            pg_catalog.btrim(p_customer->>'lastName')
        ),

        shipping_phone =
            p_customer->>'phone',

        shipping_address_line1 =
            p_shipping_address->>'addressLine1',

        shipping_address_line2 = NULLIF(
            pg_catalog.btrim(
                p_shipping_address->>'addressLine2'
            ),
            ''
        ),

        shipping_city =
            p_shipping_address->>'city',

        shipping_region =
            p_shipping_address->>'province',

        shipping_postal_code =
            p_shipping_address->>'postalCode',

        shipping_country_code =
            p_shipping_address->>'country',

        dedication = pg_catalog.btrim(p_dedication),

        updated_at = pg_catalog.now()

    WHERE id = v_order_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Checkout order not found';
    END IF;

    -- Return the order with its persisted customer email
    RETURN v_result || pg_catalog.jsonb_build_object(
        'customer_email',
        (
            SELECT o.customer_email
            FROM public.orders o
            WHERE o.id = v_order_id
        )
    );
END;
$function$;

REVOKE ALL ON FUNCTION
    public.create_idempotent_checkout_order(
        uuid, integer, text, integer,
        uuid, text, jsonb, jsonb, text, text
    )
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.create_idempotent_checkout_order(
        uuid, integer, text, integer,
        uuid, text, jsonb, jsonb, text, text
    )
TO service_role;

-- Same body as the outbox migration, plus the dedication in the snapshot.
-- Snapshots queued before this migration have no "dedication" key.
CREATE OR REPLACE FUNCTION public.enqueue_paid_order_notifications()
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
        'currency', NEW.currency,
        'dedication', NEW.dedication
    );

    INSERT INTO public.order_notification_outbox (order_id, kind, snapshot)
    VALUES (NEW.id, 'customer_confirmation', v_snapshot),
           (NEW.id, 'internal_notification', v_snapshot)
    ON CONFLICT (order_id, kind) DO NOTHING;
    RETURN NEW;
END;
$function$;
