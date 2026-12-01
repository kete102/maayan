import type { Product } from "@/lib/products";

const PROVISIONAL_IMAGE = "/images/bible-navy-leather.png";

/** Exclude the known provisional image from every storefront view. */
export function getProductImages(
	product: Pick<Product, "image_paths">
): string[] {
	return product.image_paths.filter(
		(path) => path !== PROVISIONAL_IMAGE && path.length > 0
	);
}

export function getProductImage(
	product: Pick<Product, "image_paths">
): string | null {
	return getProductImages(product)[0] ?? null;
}
