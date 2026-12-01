import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Product } from "@/lib/products";

vi.mock("@/components/cart/cart-provider", () => ({
	useCart: () => ({ addItem: vi.fn(), hydrated: true }),
}));
import { ProductPurchase } from "@/components/home/product-purchase";

const product = {
	id: "00000000-0000-4000-8000-000000000001",
	name: "Origen",
	stock: 10,
} as Product;

describe("product purchase", () => {
	it("presents the edition as limited and offers a free handwritten dedication", () => {
		const html = renderToStaticMarkup(
			createElement(ProductPurchase, { product })
		);
		expect(html).toContain("ORIGEN · Edición limitada");
		expect(html).toContain("Dedica tu Maayan.");
		expect(html).toContain("Añadir mi Maayan");
	});

	it("warns about low stock", () => {
		const html = renderToStaticMarkup(
			createElement(ProductPurchase, { product: { ...product, stock: 1 } })
		);
		expect(html).toContain("Queda 1 unidad.");
	});
});
