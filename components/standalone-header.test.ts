import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ usePathname: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: mocks.usePathname }));
vi.mock("@/components/cart/cart-provider", () => ({
	useCart: () => ({ count: 2, setIsOpen: vi.fn() }),
}));
import { StandaloneHeader } from "./standalone-header";

describe("shared header", () => {
	it("shows the cart and no back link on the home page", () => {
		mocks.usePathname.mockReturnValue("/");
		const html = renderToStaticMarkup(createElement(StandaloneHeader));
		expect(html).toContain("MAAYAN");
		expect(html).toContain("Abrir carrito, 2 artículos");
		expect(html).not.toContain("Volver");
	});
	it("shows the back link and cart on other pages", () => {
		mocks.usePathname.mockReturnValue("/waitlist");
		const html = renderToStaticMarkup(createElement(StandaloneHeader));
		expect(html).toContain("Volver");
		expect(html).toContain("Abrir carrito, 2 artículos");
	});
});
