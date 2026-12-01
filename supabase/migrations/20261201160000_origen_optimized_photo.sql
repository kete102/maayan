-- The cover photo was replaced by an optimized JPEG. Update the product so the
-- storefront, cart and checkout all read the same file from the database.
UPDATE public.products
SET image_paths = pg_catalog.array_replace(
        image_paths,
        '/Biblias blancas con detalles botánicos y cruz dorada.png',
        '/Biblias blancas con detalles botánicos y cruz dorada.jpeg'
    ),
    updated_at = pg_catalog.now()
WHERE slug = 'origen'
  AND '/Biblias blancas con detalles botánicos y cruz dorada.png' = ANY (image_paths);
