import type { Product } from "@/lib/products";

const PROVISIONAL_IMAGE = "/images/bible-navy-leather.png";

/**
 * Photos that were replaced by an optimized file. Carts saved in browsers and
 * databases that have not run the replacement migration still list the old
 * path, so it is translated instead of pointing at a file that no longer exists.
 */
const REPLACED_IMAGES: Record<string, string> = {
	"/Biblias blancas con detalles botánicos y cruz dorada.png":
		"/Biblias blancas con detalles botánicos y cruz dorada.jpeg",
};

/** Exclude the known provisional image from every storefront view. */
export function getProductImages(
	product: Pick<Product, "image_paths">
): string[] {
	return product.image_paths
		.map((path) => REPLACED_IMAGES[path] ?? path)
		.filter((path) => path !== PROVISIONAL_IMAGE && path.length > 0);
}

export function getProductImage(
	product: Pick<Product, "image_paths">
): string | null {
	return getProductImages(product)[0] ?? null;
}
