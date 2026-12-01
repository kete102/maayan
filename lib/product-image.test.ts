import { describe, expect, it } from "vitest";
import { getProductImage } from "@/lib/product-image";

describe("product images", () => {
	it("does not show the known provisional product photo", () => {
		expect(
			getProductImage({ image_paths: ["/images/bible-navy-leather.png"] })
		).toBeNull();
	});
	it("uses a non-provisional product image when present", () => {
		expect(
			getProductImage({
				image_paths: ["/images/bible-navy-leather.png", "/images/origen.jpg"],
			})
		).toBe("/images/origen.jpg");
	});
});
