import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FeaturedProduct } from "@/components/home/featured-product";
import type { Product } from "@/lib/products";

const product: Product = {
	id: "00000000-0000-4000-8000-000000000001",
	slug: "origen",
	name: "Origen",
	short_description: "Inspirada en la Creación",
	description: "Test",
	price_cents: 3300,
	stock: 5,
	image_paths: [
		"/Biblias blancas con detalles botánicos y cruz dorada.png",
		"/Libro bordado blanco bajo cielo azul.png",
	],
	features: [],
	contents: [],
	specs: [],
	active: true,
	created_at: "2026-01-01T00:00:00Z",
	updated_at: "2026-01-01T00:00:00Z",
};

describe("featured product card", () => {
	it("links to the product page with its summary, price and the launch photo", () => {
		const html = renderToStaticMarkup(
			createElement(FeaturedProduct, { product })
		);
		expect(html).toContain('href="/products/origen"');
		expect(html).toContain("Origen");
		expect(html).toContain("Inspirada en la Creación");
		expect(html).toContain("33,00");
		expect(html).toContain(encodeURIComponent("cruz dorada.jpeg"));
		expect(html).not.toContain(encodeURIComponent("cruz dorada.png"));
	});
	it("still renders without an approved image", () => {
		const html = renderToStaticMarkup(
			createElement(FeaturedProduct, {
				product: { ...product, image_paths: [] },
			})
		);
		expect(html).toContain('href="/products/origen"');
	});
});
