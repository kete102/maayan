import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ useCart: vi.fn() }));
vi.mock("@/components/cart/cart-provider", () => ({ useCart: mocks.useCart }));
import { CartDrawer } from "./cart-drawer";

describe("cart drawer storefront gate", () => {
	it("keeps an existing cart accessible without linking to checkout while closed", () => {
		mocks.useCart.mockReturnValue({
			isOpen: true,
			items: [
				{
					quantity: 1,
					product: {
						id: "1",
						slug: "origen",
						name: "Origen",
						short_description: "Biblia",
						image_paths: [],
						stock: 1,
						price_cents: 2800,
					},
				},
			],
			count: 1,
			subtotal: 2800,
			setIsOpen: vi.fn(),
			updateQuantity: vi.fn(),
			removeItem: vi.fn(),
		});
		const closed = renderToStaticMarkup(
			createElement(CartDrawer, { storefrontOpen: false })
		);
		expect(closed).toContain("La tienda no está disponible en este momento");
		expect(closed).not.toContain('href="/checkout"');
		expect(closed).not.toContain('href="/products/origen"');
		const open = renderToStaticMarkup(
			createElement(CartDrawer, { storefrontOpen: true })
		);
		expect(open).toContain('href="/checkout"');
		expect(open).toContain('href="/products/origen"');
	});
});
