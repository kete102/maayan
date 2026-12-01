import { describe, expect, it } from "vitest";
import { addCartItem } from "@/components/cart/cart-provider";
import type { Product } from "@/lib/products";

const product = {
	id: "product-1",
	name: "Origen",
	price_cents: 2800,
	stock: 4,
} as Product;

describe("addCartItem", () => {
	it("refreshes the product snapshot and clamps stock even at the quantity limit", () => {
		const previous = [{ product, quantity: 2 }];
		const fresh = { ...product, price_cents: 3300, stock: 1 };
		const result = addCartItem(previous, fresh, 1);

		expect(result).toEqual([{ product: fresh, quantity: 1 }]);
		expect(previous).toEqual([{ product, quantity: 2 }]);
	});

	it("refreshes prices without exceeding the per-order quantity limit", () => {
		const fresh = { ...product, price_cents: 3300 };
		expect(addCartItem([{ product, quantity: 2 }], fresh, 1)).toEqual([
			{ product: fresh, quantity: 2 },
		]);
	});

	it("adds items subject to stock and rejects invalid quantities", () => {
		expect(addCartItem([], { ...product, stock: 1 }, 2)[0].quantity).toBe(1);
		expect(addCartItem([], product, 0)).toEqual([]);
		expect(addCartItem([], product, 1.5)).toEqual([]);
	});

	it("keeps a trimmed dedication with the item and keeps it when adding more units", () => {
		const first = addCartItem([], product, 1, "  Para Ana  ");
		expect(first).toEqual([{ product, quantity: 1, dedication: "Para Ana" }]);
		expect(addCartItem(first, product, 1)).toEqual([
			{ product, quantity: 2, dedication: "Para Ana" },
		]);
		expect(addCartItem(first, product, 1, "Para Luis")[0].dedication).toBe(
			"Para Luis"
		);
	});

	it("ignores blank or over-long dedications", () => {
		expect(addCartItem([], product, 1, "   ")[0]).not.toHaveProperty(
			"dedication"
		);
		expect(addCartItem([], product, 1, "x".repeat(301))[0]).not.toHaveProperty(
			"dedication"
		);
	});
});
