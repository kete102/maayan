-- Recovery credentials and recipient rate keys are no longer needed after
-- their validity window. Only these metadata tables are touched; orders and
-- reservations are deliberately outside the scope of this worker.
CREATE INDEX checkout_recovery_email_limits_window_idx
    ON public.checkout_recovery_email_limits (window_started_at);

CREATE FUNCTION public.cleanup_checkout_recovery(p_limit integer DEFAULT 100)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO '' AS $function$
DECLARE v_links integer; v_grants integer; v_limits integer;
BEGIN
    IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 500 THEN
        RAISE EXCEPTION 'Invalid recovery cleanup limit';
    END IF;

    WITH expired AS (
        SELECT l.token_hash FROM public.checkout_recovery_links l
        WHERE l.expires_at <= pg_catalog.now()
        ORDER BY l.expires_at, l.token_hash
        LIMIT p_limit FOR UPDATE SKIP LOCKED
    )
    DELETE FROM public.checkout_recovery_links l USING expired e
    WHERE l.token_hash = e.token_hash;
    GET DIAGNOSTICS v_links = ROW_COUNT;

    WITH expired AS (
        SELECT g.order_id, g.browser_hash FROM public.checkout_recovery_grants g
        WHERE g.expires_at <= pg_catalog.now()
        ORDER BY g.expires_at, g.order_id, g.browser_hash
        LIMIT p_limit FOR UPDATE SKIP LOCKED
    )
    DELETE FROM public.checkout_recovery_grants g USING expired e
    WHERE g.order_id = e.order_id AND g.browser_hash = e.browser_hash;
    GET DIAGNOSTICS v_grants = ROW_COUNT;

    -- Retain the full hour used for recipient rate limiting. A concurrent
    -- request either updates the locked row or creates a new window afterward.
    WITH expired AS (
        SELECT r.email_hash FROM public.checkout_recovery_email_limits r
        WHERE r.window_started_at <= pg_catalog.now() - interval '1 hour'
        ORDER BY r.window_started_at, r.email_hash
        LIMIT p_limit FOR UPDATE SKIP LOCKED
    )
    DELETE FROM public.checkout_recovery_email_limits r USING expired e
    WHERE r.email_hash = e.email_hash;
    GET DIAGNOSTICS v_limits = ROW_COUNT;

    RETURN pg_catalog.jsonb_build_object('links', v_links, 'grants', v_grants, 'rateLimits', v_limits);
END;
$function$;

REVOKE ALL ON FUNCTION public.cleanup_checkout_recovery(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_checkout_recovery(integer) TO service_role;
