import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ useCart: vi.fn() }));
vi.mock("@/components/cart/cart-provider", () => ({ useCart: mocks.useCart }));
import { CartPageClient } from "./cart-page-client";

describe("cart product link", () => {
	it.each([[[]], [["/images/bible-navy-leather.png"]], [["/approved.png"]]])(
		"has an accessible name with image paths %j",
		(imagePaths) => {
			mocks.useCart.mockReturnValue({
				hydrated: true,
				items: [
					{
						quantity: 1,
						product: {
							id: "1",
							slug: "origen",
							name: "Origen",
							short_description: "Biblia",
							image_paths: imagePaths,
							stock: 1,
							price_cents: 3300,
						},
					},
				],
				subtotal: 3300,
				updateQuantity: vi.fn(),
				removeItem: vi.fn(),
			});
			const html = renderToStaticMarkup(createElement(CartPageClient));
			expect(html).toContain('aria-label="Ver Origen"');
		}
	);
});
