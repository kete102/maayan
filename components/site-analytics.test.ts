import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ usePathname: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: mocks.usePathname }));

import { Analytics } from "@vercel/analytics/next";
import { sanitizeAnalyticsEvent, SiteAnalytics } from "./site-analytics";

describe("site analytics privacy", () => {
	it("removes query strings and fragments from absolute and relative events", () => {
		expect(
			sanitizeAnalyticsEvent({
				type: "pageview",
				url: "https://maayan.shop/checkout/success?session_id=cs_test_secret#private",
			})
		).toEqual({
			type: "pageview",
			url: "https://maayan.shop/checkout/success",
		});
		expect(
			sanitizeAnalyticsEvent({
				type: "event",
				url: "/products/origen?email=private#token",
			})
		).toEqual({ type: "event", url: "/products/origen" });
	});

	it("drops recovery events even if the script was already loaded", () => {
		for (const url of [
			"https://maayan.shop/checkout/recover#token",
			"/checkout/recover/?token=secret",
		]) {
			expect(sanitizeAnalyticsEvent({ type: "pageview", url })).toBeNull();
		}
	});

	it("drops malformed and unsupported URLs", () => {
		for (const url of [
			"not a url",
			"//example.com/path",
			"javascript:alert(1)",
		]) {
			expect(sanitizeAnalyticsEvent({ type: "pageview", url })).toBeNull();
		}
	});

	it("wires the filter and does not mount analytics on recovery", () => {
		mocks.usePathname.mockReturnValue("/checkout/success");
		const element = SiteAnalytics();
		expect(element?.type).toBe(Analytics);
		expect(element?.props.beforeSend).toBe(sanitizeAnalyticsEvent);
		mocks.usePathname.mockReturnValue("/checkout/recover");
		expect(SiteAnalytics()).toBeNull();
	});
});
