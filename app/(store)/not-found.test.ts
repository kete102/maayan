import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import NotFound from "@/app/(store)/not-found";

describe("storefront not-found page", () => {
	it("explains the error and offers useful navigation", () => {
		const markup = renderToStaticMarkup(createElement(NotFound));

		expect(markup).toContain("Página no encontrada");
		expect(markup).toContain('aria-label="Opciones de navegación"');
		expect(markup).toContain('href="/products/origen"');
		expect(markup).toContain("Explorar las Biblias");
		expect(markup).toContain('href="/"');
		expect(markup).toContain("Volver al inicio");
	});
});
