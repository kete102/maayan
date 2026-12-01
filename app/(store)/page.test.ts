import { Children, isValidElement } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: vi.fn() }));
vi.mock("@/lib/storefront", () => ({ isStorefrontOpen: vi.fn() }));
import HomePage from "@/app/(store)/page";
import { Hero } from "@/components/home/hero";
import { AboutIntro } from "@/components/home/about-intro";
import { isStorefrontOpen } from "@/lib/storefront";

describe("landing sales state", () => {
	it("keeps the waitlist view while closed", async () => {
		vi.mocked(isStorefrontOpen).mockReturnValue(false);
		const page = await HomePage();
		const children = Children.toArray(page.props.children.props.children);
		expect(
			children.some(
				(child) => isValidElement(child) && child.type === AboutIntro
			)
		).toBe(true);
		expect(
			children.some(
				(child) =>
					isValidElement<{ storefrontOpen?: boolean }>(child) &&
					child.type === Hero &&
					child.props.storefrontOpen === false
			)
		).toBe(true);
	});
	it("links to the separate product page once sales are open", async () => {
		vi.mocked(isStorefrontOpen).mockReturnValue(true);
		const page = await HomePage();
		const children = Children.toArray(page.props.children.props.children);
		expect(children).toHaveLength(2);
		expect(
			children.some(
				(child) =>
					isValidElement<{ storefrontOpen?: boolean }>(child) &&
					child.type === Hero &&
					child.props.storefrontOpen === true
			)
		).toBe(true);
	});
});
