import { Children, isValidElement } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: vi.fn() }));
vi.mock("@/lib/storefront", () => ({ isStorefrontOpen: vi.fn() }));
vi.mock("@/lib/storefront-product", () => ({ getStorefrontProduct: vi.fn() }));
import HomePage from "@/app/(store)/page";
import { Hero } from "@/components/home/hero";
import { AboutIntro } from "@/components/home/about-intro";
import { FeaturedProduct } from "@/components/home/featured-product";
import type { Product } from "@/lib/products";
import { getStorefrontProduct } from "@/lib/storefront-product";
import { isStorefrontOpen } from "@/lib/storefront";

describe("landing sales state", () => {
	it("keeps the waitlist view while closed", async () => {
		vi.mocked(isStorefrontOpen).mockReturnValue(false);
		vi.mocked(getStorefrontProduct).mockClear();
		const page = await HomePage();
		const children = Children.toArray(page.props.children.props.children);
		expect(children).toHaveLength(2);
		expect(getStorefrontProduct).not.toHaveBeenCalled();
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
		vi.mocked(getStorefrontProduct).mockResolvedValue({
			slug: "origen",
		} as Product);
		const page = await HomePage();
		const children = Children.toArray(page.props.children.props.children);
		expect(children).toHaveLength(3);
		expect(children[1]).toMatchObject({
			type: FeaturedProduct,
			props: { product: { slug: "origen" } },
		});
		expect(children[2]).toMatchObject({ type: AboutIntro });
		expect(
			children.some(
				(child) =>
					isValidElement<{ storefrontOpen?: boolean }>(child) &&
					child.type === Hero &&
					child.props.storefrontOpen === true
			)
		).toBe(true);
	});
	it("skips the product card when the product cannot be loaded", async () => {
		vi.mocked(isStorefrontOpen).mockReturnValue(true);
		vi.mocked(getStorefrontProduct).mockResolvedValue(null);
		const page = await HomePage();
		const children = Children.toArray(page.props.children.props.children);
		expect(children).toHaveLength(2);
	});
});
