import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import GlobalNotFound from "@/app/not-found";
import StoreNotFound from "@/app/(store)/not-found";

describe("storefront not-found page", () => {
	it("renders the branded experience for unmatched URLs", () => {
		const markup = renderToStaticMarkup(createElement(GlobalNotFound));

		expect(markup).toContain("Página no encontrada");
		expect(markup).toContain('aria-label="Opciones de navegación"');
		expect(markup).toContain('href="/products/origen"');
		expect(markup).toContain("Explorar las Biblias");
		expect(markup).toContain('href="/"');
		expect(markup).toContain("Volver al inicio");
	});

	it("reuses the same experience for route-level not-found errors", () => {
		expect(renderToStaticMarkup(createElement(StoreNotFound))).toBe(
			renderToStaticMarkup(createElement(GlobalNotFound))
		);
	});
});
