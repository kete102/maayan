import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	connection: vi.fn(),
	isStorefrontOpen: vi.fn(),
	getStorefrontProduct: vi.fn(),
	notFound: vi.fn((): never => {
		throw new Error("NOT_FOUND");
	}),
}));
vi.mock("next/server", () => ({ connection: mocks.connection }));
vi.mock("next/navigation", () => ({ notFound: mocks.notFound }));
vi.mock("@/lib/storefront", () => ({
	isStorefrontOpen: mocks.isStorefrontOpen,
}));
vi.mock("@/lib/storefront-product", () => ({
	getStorefrontProduct: mocks.getStorefrontProduct,
}));

import ProductPage, { generateMetadata } from "./page";
import { GET as redirectProducts } from "../route";
import { StorefrontProduct } from "@/components/home/storefront-product";

const props = { params: Promise.resolve({ slug: "origen" }) };
const product = { name: "Origen", short_description: "Edición artesanal" };

beforeEach(() => vi.clearAllMocks());

describe("product page", () => {
	it("redirects /products to the Origen page", () => {
		const response = redirectProducts(
			new Request("https://maayan.shop/products")
		);
		expect(response.status).toBe(307);
		expect(response.headers.get("location")).toBe(
			"https://maayan.shop/products/origen"
		);
	});
	it("does not load products before the storefront opens", async () => {
		mocks.isStorefrontOpen.mockReturnValue(false);
		await expect(ProductPage(props)).rejects.toThrow("NOT_FOUND");
		expect(mocks.getStorefrontProduct).not.toHaveBeenCalled();
	});
	it("renders the requested product and its metadata when open", async () => {
		mocks.isStorefrontOpen.mockReturnValue(true);
		mocks.getStorefrontProduct.mockResolvedValue(product);
		const page = await ProductPage(props);
		expect(page.type).toBe(StorefrontProduct);
		expect(page.props.product).toBe(product);
		expect(mocks.getStorefrontProduct).toHaveBeenCalledWith("origen");
		expect(await generateMetadata(props)).toEqual({
			title: "Origen — Maayan",
			description: "Edición artesanal",
		});
	});
	it("returns not found when the product is unavailable", async () => {
		mocks.isStorefrontOpen.mockReturnValue(true);
		mocks.getStorefrontProduct.mockResolvedValue(null);
		await expect(ProductPage(props)).rejects.toThrow("NOT_FOUND");
	});
});
