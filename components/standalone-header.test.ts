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
	it("shows the wordmark and cart without a back link", () => {
		mocks.usePathname.mockReturnValue("/");
		const html = renderToStaticMarkup(createElement(StandaloneHeader));
		expect(html).toContain("MAAYAN");
		expect(html).toContain("Abrir carrito, 2 artículos");
		expect(html).not.toContain("Volver");
		mocks.usePathname.mockReturnValue("/waitlist");
		expect(renderToStaticMarkup(createElement(StandaloneHeader))).not.toContain(
			"Volver"
		);
	});
	it("links to the Bibles and the story once sales are open", () => {
		mocks.usePathname.mockReturnValue("/");
		const html = renderToStaticMarkup(
			createElement(StandaloneHeader, { storefrontOpen: true })
		);
		expect(html).toContain('href="/products/origen"');
		expect(html).toContain("Biblias");
		expect(html).toContain('href="/about"');
		expect(html).toContain("Conócenos");
	});
	it("offers the mobile menu button only when there is something to open", () => {
		mocks.usePathname.mockReturnValue("/");
		const open = renderToStaticMarkup(
			createElement(StandaloneHeader, { storefrontOpen: true })
		);
		expect(open).toContain("Abrir menú");
		expect(open).not.toContain("Cerrar menú");
		const closed = renderToStaticMarkup(createElement(StandaloneHeader));
		expect(closed).not.toContain("Abrir menú");
	});
	it("hides links to pages that are unavailable before launch", () => {
		mocks.usePathname.mockReturnValue("/");
		const html = renderToStaticMarkup(createElement(StandaloneHeader));
		expect(html).not.toContain("/products/origen");
		expect(html).not.toContain("/about");
	});
});
