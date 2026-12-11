import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	createClient: vi.fn(),
	rpc: vi.fn(),
	maybeSingle: vi.fn(),
}));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));

async function getStorefrontProduct(slug: string) {
	const storefront = await import("@/lib/storefront-product");
	return storefront.getStorefrontProduct(slug);
}

const product = {
	id: "00000000-0000-4000-8000-000000000001",
	slug: "origen",
	name: "Origen",
	short_description: "Test",
	description: "Test",
	price_cents: 2800,
	stock: 1,
	image_paths: [],
	features: [],
	contents: [],
	specs: [],
	active: true,
	created_at: "2026-01-01T00:00:00Z",
	updated_at: "2026-01-01T00:00:00Z",
};
beforeEach(() => {
	vi.resetModules();
	vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost:54321");
	vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "public-key");
	vi.stubEnv("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", "pk_test_fixture");
	mocks.createClient.mockReturnValue({ rpc: mocks.rpc });
	mocks.rpc.mockReturnValue({ maybeSingle: mocks.maybeSingle });
});
afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});

describe("public storefront product", () => {
	it("reads the requested product using the public key", async () => {
		mocks.maybeSingle.mockResolvedValueOnce({ data: product, error: null });
		expect(await getStorefrontProduct("origen")).toEqual(product);
		expect(mocks.createClient).toHaveBeenCalledWith(
			"http://localhost:54321",
			"public-key",
			expect.any(Object)
		);
		expect(mocks.rpc).toHaveBeenCalledWith("get_storefront_product", {
			p_slug: "origen",
		});
	});
	it("passes other requested slugs to the public RPC", async () => {
		mocks.maybeSingle.mockResolvedValueOnce({
			data: { ...product, slug: "otra-edicion" },
			error: null,
		});
		expect(await getStorefrontProduct("otra-edicion")).toMatchObject({
			slug: "otra-edicion",
		});
		expect(mocks.rpc).toHaveBeenCalledWith("get_storefront_product", {
			p_slug: "otra-edicion",
		});
	});
	it("fails closed if the product is absent, inactive or the query fails", async () => {
		mocks.maybeSingle.mockResolvedValueOnce({ data: null, error: null });
		expect(await getStorefrontProduct("origen")).toBeNull();
		mocks.maybeSingle.mockResolvedValueOnce({
			data: { ...product, active: false },
			error: null,
		});
		expect(await getStorefrontProduct("origen")).toBeNull();
		mocks.maybeSingle.mockResolvedValueOnce({
			data: null,
			error: { message: "sensitive provider detail" },
		});
		expect(await getStorefrontProduct("origen")).toBeNull();
	});
	it.each(["SUPABASE_SECRET_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const)(
		"rejects missing publishable credentials even when %s is configured",
		async (otherKey) => {
			vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
			vi.stubEnv("SUPABASE_SECRET_KEY", undefined);
			vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", undefined);
			vi.stubEnv(otherKey, "test-only-key");
			await expect(getStorefrontProduct("origen")).rejects.toMatchObject({
				issues: [{ path: ["supabasePublishableKey"] }],
			});
			expect(mocks.createClient).not.toHaveBeenCalled();
		}
	);
	it("does not cache product availability across requests", async () => {
		const mockFetch = vi
			.fn()
			.mockResolvedValue(new Response(null, { status: 200 }));
		vi.stubGlobal("fetch", mockFetch);
		mocks.maybeSingle.mockResolvedValueOnce({ data: product, error: null });
		await getStorefrontProduct("origen");
		const options = mocks.createClient.mock.calls[0][2];
		await options.global.fetch(
			"http://localhost:54321/rest/v1/rpc/get_storefront_product",
			{}
		);
		expect(mockFetch).toHaveBeenCalledWith(
			expect.any(String),
			expect.objectContaining({
				cache: "no-store",
				signal: expect.any(AbortSignal),
			})
		);
	});
});
