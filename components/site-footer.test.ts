import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SiteFooter } from "@/components/site-footer";

describe("site footer", () => {
	it("offers social links that open in a new tab", () => {
		const html = renderToStaticMarkup(createElement(SiteFooter));
		expect(html).toMatch(
			/href="https:\/\/www\.instagram\.com\/[^"]+"[^>]*target="_blank"/
		);
		expect(html).toMatch(
			/href="https:\/\/www\.tiktok\.com\/[^"]+"[^>]*target="_blank"/
		);
	});

	it("offers an email link next to the social links", () => {
		const html = renderToStaticMarkup(createElement(SiteFooter));
		expect(html).toContain('href="mailto:info@maayan.shop"');
		expect(html).toContain("Escribir a M A A Y A N por correo");
		expect(html).not.toMatch(/mailto:info@maayan\.shop"[^>]*target=/);
	});
});
