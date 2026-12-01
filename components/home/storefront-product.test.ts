import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Product } from "@/lib/products";

vi.mock("@/components/home/product-purchase", () => ({
	ProductPurchase: () => createElement("button", null, "Añadir mi Maayan"),
}));
import { StorefrontProduct } from "@/components/home/storefront-product";

const product: Product = {
	id: "00000000-0000-4000-8000-000000000001",
	slug: "origen",
	name: "Origen",
	short_description: "Test",
	description: "Test",
	price_cents: 2800,
	stock: 1,
	image_paths: ["/images/bible-navy-leather.png"],
	features: [],
	contents: [],
	specs: [],
	active: true,
	created_at: "2026-01-01T00:00:00Z",
	updated_at: "2026-01-01T00:00:00Z",
};

describe("storefront product", () => {
	it("fails closed if the product is unavailable", () => {
		const html = renderToStaticMarkup(
			createElement(StorefrontProduct, { product: null })
		);
		expect(html).toContain("No podemos mostrar esta edición");
		expect(html).not.toContain("Añadir mi Maayan");
	});
	it("does not offer reserved-out stock", () => {
		const html = renderToStaticMarkup(
			createElement(StorefrontProduct, { product: { ...product, stock: 0 } })
		);
		expect(html).toContain("No disponible en este momento");
		expect(html).not.toContain("Añadir mi Maayan");
	});
	it("offers the available edition without showing its provisional image", () => {
		const html = renderToStaticMarkup(
			createElement(StorefrontProduct, { product })
		);
		expect(html).toContain("Añadir mi Maayan");
		expect(html).toContain("Imagen del producto pendiente");
		expect(html).not.toContain("/images/bible-navy-leather.png");
	});
	it("renders all customer-facing product details and ignores malformed specs", () => {
		const html = renderToStaticMarkup(
			createElement(StorefrontProduct, {
				product: {
					...product,
					image_paths: [
						"/images/bible-navy-leather.png",
						"/images/first.jpg",
						"/images/second.jpg",
					],
					features: ["Forrada a mano"],
					contents: ["Glosario"],
					specs: [
						{ label: "Traducción", value: "NVI" },
						null,
						{ label: "Invalid", value: 42 },
					],
				},
			})
		);
		expect(html).toContain("Glosario");
		expect(html).toContain("Traducción");
		expect(html).toContain("NVI");
		expect(html).not.toContain("Invalid");
		expect(html).toContain("%2Fimages%2Ffirst.jpg");
		expect(html).not.toContain("%2Fimages%2Fsecond.jpg");
		expect(html).toContain("Imagen siguiente");
		expect(html).toContain("Imagen anterior");
		expect(html).toContain("imagen 1 de 2");
		expect(html).not.toContain("/images/bible-navy-leather.png");
	});
	it("lists the specs and contents in the details section", () => {
		const html = renderToStaticMarkup(
			createElement(StorefrontProduct, {
				product: {
					...product,
					contents: ["Índice", "Glosario", "Notas a pie de página"],
					specs: [{ label: "Páginas", value: "992" }],
				},
			})
		);
		expect(html).toContain("Los detalles de ORIGEN");
		expect(html).toContain("Cuidada en cada detalle.");
		expect(html).toContain("Páginas");
		expect(html).toContain("992");
		expect(html).toContain("Contenido");
		expect(html).toContain("Índice, glosario, notas a pie de página.");
	});
	it("does not show the details section when the product is unavailable", () => {
		const html = renderToStaticMarkup(
			createElement(StorefrontProduct, { product: null })
		);
		expect(html).not.toContain("Cuidada en cada detalle.");
	});
});
