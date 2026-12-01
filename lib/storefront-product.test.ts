import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	createClient: vi.fn(),
	rpc: vi.fn(),
	maybeSingle: vi.fn(),
}));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));
import { getStorefrontProduct } from "@/lib/storefront-product";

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
function configure() {
	vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost:54321");
	vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "public-key");
	mocks.createClient.mockReturnValue({ rpc: mocks.rpc });
	mocks.rpc.mockReturnValue({ maybeSingle: mocks.maybeSingle });
}
afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});

describe("public storefront product", () => {
	it("reads the requested product using the public key", async () => {
		configure();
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
		configure();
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
		configure();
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
	it("does not fall back to service credentials when the public key is missing", async () => {
		vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost:54321");
		vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
		vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
		vi.stubEnv("SUPABASE_SECRET_KEY", "private-key");
		expect(await getStorefrontProduct("origen")).toBeNull();
		expect(mocks.createClient).not.toHaveBeenCalled();
	});
	it("accepts the legacy public key if the publishable key is empty", async () => {
		configure();
		vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
		vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "legacy-public-key");
		mocks.maybeSingle.mockResolvedValueOnce({ data: product, error: null });
		expect(await getStorefrontProduct("origen")).toEqual(product);
		expect(mocks.createClient).toHaveBeenCalledWith(
			"http://localhost:54321",
			"legacy-public-key",
			expect.any(Object)
		);
	});
	it("does not cache product availability across requests", async () => {
		configure();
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
