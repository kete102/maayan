-- Public storefront data only; reservation records and customer details stay private.
-- Active reservations count even after expires_at, matching reserve_stock.
CREATE FUNCTION public.get_storefront_product(p_slug text)
RETURNS TABLE (
    id uuid, slug text, name text, short_description text, description text,
    price_cents integer, stock integer, image_paths text[], features text[],
    contents text[], specs jsonb, active boolean, created_at timestamptz, updated_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
    SELECT p.id, p.slug, p.name, p.short_description, p.description, p.price_cents,
           GREATEST(p.stock - COALESCE(SUM(r.quantity) FILTER (WHERE r.status = 'active'), 0), 0)::integer,
           p.image_paths, p.features, p.contents, p.specs, p.active, p.created_at, p.updated_at
    FROM public.products p
    LEFT JOIN public.stock_reservations r ON r.product_id = p.id
    WHERE p.active AND p.slug = p_slug
    GROUP BY p.id;
$function$;

REVOKE ALL ON FUNCTION public.get_storefront_product(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_storefront_product(text) TO anon, authenticated, service_role;
