import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProductImageCarousel } from "./product-image-carousel";

describe("product image carousel", () => {
	it("shows a placeholder without controls when there are no images", () => {
		const html = renderToStaticMarkup(
			createElement(ProductImageCarousel, { productName: "Origen", images: [] })
		);
		expect(html).toContain("Imagen del producto pendiente");
		expect(html).not.toContain("Imagen siguiente");
	});

	it("shows one image without carousel controls", () => {
		const html = renderToStaticMarkup(
			createElement(ProductImageCarousel, {
				productName: "Origen",
				images: ["/first.png"],
			})
		);
		expect(html).toContain("%2Ffirst.png");
		expect(html).not.toContain("Imagen siguiente");
		expect(html).not.toContain("Imagen anterior");
	});

	it("announces the current image to screen readers when there are several", () => {
		const html = renderToStaticMarkup(
			createElement(ProductImageCarousel, {
				productName: "Origen",
				images: ["/first.png", "/second.png"],
			})
		);
		expect(html).toMatch(
			/class="sr-only" aria-live="polite"[^>]*>Imagen 1 de 2/
		);
	});

	it("has no live region for a single image", () => {
		const html = renderToStaticMarkup(
			createElement(ProductImageCarousel, {
				productName: "Origen",
				images: ["/first.png"],
			})
		);
		expect(html).not.toContain("aria-live");
	});
});
