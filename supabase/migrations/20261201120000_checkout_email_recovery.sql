-- Email recovery is separate from customer accounts. Only hashes of the
-- bearer links, recipient rate-limit keys, and browser credentials are kept.
CREATE TABLE public.checkout_recovery_email_limits (
    email_hash text PRIMARY KEY CHECK (email_hash ~ '^[a-f0-9]{64}$'),
    window_started_at timestamptz NOT NULL DEFAULT now(),
    request_count integer NOT NULL CHECK (request_count BETWEEN 1 AND 3)
);

CREATE TABLE public.checkout_recovery_links (
    token_hash text PRIMARY KEY CHECK (token_hash ~ '^[a-f0-9]{64}$'),
    order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
    recipient_hash text NOT NULL CHECK (recipient_hash ~ '^[a-f0-9]{64}$'),
    expires_at timestamptz NOT NULL DEFAULT (now() + interval '20 minutes'),
    consumed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.checkout_recovery_grants (
    order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
    browser_hash text NOT NULL CHECK (browser_hash ~ '^[a-f0-9]{64}$'),
    expires_at timestamptz NOT NULL,
    PRIMARY KEY (order_id, browser_hash)
);

ALTER TABLE public.checkout_recovery_email_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checkout_recovery_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checkout_recovery_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.checkout_recovery_email_limits, public.checkout_recovery_links, public.checkout_recovery_grants FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.checkout_recovery_email_limits, public.checkout_recovery_links, public.checkout_recovery_grants TO service_role;
CREATE INDEX checkout_recovery_links_expiry_idx ON public.checkout_recovery_links (expires_at);
CREATE INDEX checkout_recovery_grants_expiry_idx ON public.checkout_recovery_grants (expires_at);

CREATE FUNCTION public.claim_checkout_recovery_email(p_email_hash text)
RETURNS boolean LANGUAGE plpgsql SET search_path TO '' AS $function$
DECLARE v_count integer;
BEGIN
    IF p_email_hash IS NULL OR p_email_hash !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Invalid recovery rate key'; END IF;
    INSERT INTO public.checkout_recovery_email_limits AS r (email_hash, window_started_at, request_count)
    VALUES (p_email_hash, pg_catalog.clock_timestamp(), 1)
    ON CONFLICT (email_hash) DO UPDATE
    SET window_started_at = CASE WHEN r.window_started_at <= pg_catalog.clock_timestamp() - interval '1 hour' THEN pg_catalog.clock_timestamp() ELSE r.window_started_at END,
        request_count = CASE WHEN r.window_started_at <= pg_catalog.clock_timestamp() - interval '1 hour' THEN 1 ELSE r.request_count + 1 END
    WHERE r.window_started_at <= pg_catalog.clock_timestamp() - interval '1 hour' OR r.request_count < 3
    RETURNING request_count INTO v_count;
    RETURN FOUND;
END;
$function$;

-- Preserve the local part's case: it is not safe to assume all mailboxes
-- treat it case-insensitively. The domain is case-insensitive.
CREATE FUNCTION public.find_checkout_recovery_orders(p_email text)
RETURNS TABLE(order_id uuid, attempt_id uuid, created_at timestamptz)
LANGUAGE sql STABLE SET search_path TO '' AS $function$
    SELECT o.id, o.checkout_attempt_id, o.created_at FROM public.orders o
    WHERE o.customer_email IS NOT NULL AND o.checkout_attempt_id IS NOT NULL
      AND pg_catalog.split_part(o.customer_email, '@', 1) = pg_catalog.split_part(p_email, '@', 1)
      AND pg_catalog.lower(pg_catalog.split_part(o.customer_email, '@', 2)) = pg_catalog.lower(pg_catalog.split_part(p_email, '@', 2))
    ORDER BY o.created_at DESC, o.id DESC LIMIT 10;
$function$;

CREATE FUNCTION public.redeem_checkout_recovery_link(p_token_hash text, p_browser_hash text)
RETURNS uuid LANGUAGE plpgsql SET search_path TO '' AS $function$
DECLARE v_order_id uuid; v_attempt_id uuid;
BEGIN
    IF p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$' OR p_browser_hash IS NULL OR p_browser_hash !~ '^[a-f0-9]{64}$' THEN
        RAISE EXCEPTION 'Invalid recovery credentials';
    END IF;
    -- Lock the order as well: a link sent to an old email address must not
    -- authorize an order after its contact address has changed.
    SELECT l.order_id INTO v_order_id
    FROM public.checkout_recovery_links l JOIN public.orders o ON o.id = l.order_id
    WHERE l.token_hash = p_token_hash AND l.consumed_at IS NULL AND l.expires_at > pg_catalog.clock_timestamp()
      AND o.customer_email IS NOT NULL
      AND l.recipient_hash = pg_catalog.encode(extensions.digest(
          pg_catalog.convert_to(pg_catalog.split_part(o.customer_email, '@', 1) || '@' || pg_catalog.lower(pg_catalog.split_part(o.customer_email, '@', 2)), 'UTF8'), 'sha256'), 'hex')
    FOR UPDATE OF l, o;
    IF NOT FOUND THEN RETURN NULL; END IF;
    UPDATE public.checkout_recovery_links
    SET consumed_at = pg_catalog.clock_timestamp()
    WHERE token_hash = p_token_hash AND consumed_at IS NULL AND expires_at > pg_catalog.clock_timestamp()
    RETURNING order_id INTO v_order_id;
    IF NOT FOUND THEN RETURN NULL; END IF;
    SELECT checkout_attempt_id INTO STRICT v_attempt_id FROM public.orders WHERE id = v_order_id;
    IF v_attempt_id IS NULL THEN RAISE EXCEPTION 'Missing checkout attempt'; END IF;
    INSERT INTO public.checkout_recovery_grants (order_id, browser_hash, expires_at)
    VALUES (v_order_id, p_browser_hash, pg_catalog.clock_timestamp() + interval '24 hours')
    ON CONFLICT (order_id, browser_hash) DO UPDATE SET expires_at = EXCLUDED.expires_at;
    RETURN v_attempt_id;
END;
$function$;

CREATE FUNCTION public.get_checkout_recovery_grant(p_attempt_id uuid, p_browser_hash text)
RETURNS TABLE(id uuid, status text, stripe_checkout_session_id text, total_cents integer, currency text)
LANGUAGE sql STABLE SET search_path TO '' AS $function$
    SELECT o.id, o.status, o.stripe_checkout_session_id, o.total_cents, o.currency
    FROM public.orders o JOIN public.checkout_recovery_grants g ON g.order_id = o.id
    WHERE o.checkout_attempt_id = p_attempt_id AND g.browser_hash = p_browser_hash AND g.expires_at > pg_catalog.now();
$function$;

REVOKE ALL ON FUNCTION public.claim_checkout_recovery_email(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.find_checkout_recovery_orders(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.redeem_checkout_recovery_link(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_checkout_recovery_grant(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_checkout_recovery_email(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.find_checkout_recovery_orders(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.redeem_checkout_recovery_link(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_checkout_recovery_grant(uuid, text) TO service_role;
