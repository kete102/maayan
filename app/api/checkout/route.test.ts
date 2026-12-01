import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/check-rate-limit", () => ({ checkRateLimit: vi.fn() }));
vi.mock("@/lib/checkout-cookie", () => ({ getCheckoutBrowserSecret: vi.fn() }));
vi.mock("@/services/checkout", () => ({ startCheckout: vi.fn() }));

import { POST } from "@/app/api/checkout/route";
import { checkRateLimit } from "@/lib/check-rate-limit";
import { getCheckoutBrowserSecret } from "@/lib/checkout-cookie";
import { startCheckout } from "@/services/checkout";
import { CheckoutError } from "@/errors/checkout";

afterEach(() => {
	vi.unstubAllEnvs();
	vi.useRealTimers();
});

describe("checkout sales switch", () => {
	it("does not permit sales before the launch time even if enabled", async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-12-01T07:59:59Z"));
		vi.stubEnv("NODE_ENV", "production");
		vi.stubEnv("APP_URL", "https://maayan.shop");
		vi.stubEnv("CHECKOUT_ENABLED", "true");
		const response = await POST(
			new Request("https://maayan.shop/api/checkout", {
				method: "POST",
				headers: { origin: "https://maayan.shop" },
			})
		);
		expect(response.status).toBe(503);
		expect((await response.json()).code).toBe("CHECKOUT_DISABLED");
		expect(startCheckout).not.toHaveBeenCalled();
	});
	it.each([undefined, "false", "TRUE", "1"])(
		"rejects new orders in production when CHECKOUT_ENABLED is %s",
		async (value) => {
			vi.stubEnv("NODE_ENV", "production");
			vi.stubEnv("APP_URL", "https://maayan.shop");
			vi.stubEnv("CHECKOUT_ENABLED", value);

			const response = await POST(
				new Request("https://maayan.shop/api/checkout", {
					method: "POST",
					headers: { origin: "https://maayan.shop" },
				})
			);

			expect(response.status).toBe(503);
			expect(await response.json()).toEqual({
				code: "CHECKOUT_DISABLED",
				error: "La compra no está disponible en este momento.",
			});
			expect(response.headers.get("Cache-Control")).toBe("no-store");
			expect(checkRateLimit).not.toHaveBeenCalled();
			expect(startCheckout).not.toHaveBeenCalled();
		}
	);

	it("allows explicitly enabled production requests to reach validation", async () => {
		vi.stubEnv("NODE_ENV", "production");
		vi.stubEnv("APP_URL", "https://maayan.shop");
		vi.stubEnv("CHECKOUT_ENABLED", "true");

		const response = await POST(
			new Request("https://maayan.shop/api/checkout", {
				method: "POST",
				headers: { origin: "https://maayan.shop" },
			})
		);

		expect(response.status).toBe(400);
		expect((await response.json()).code).toBe("INVALID_JSON");
		expect(checkRateLimit).toHaveBeenCalledOnce();
	});
});

describe("checkout request validation", () => {
	const valid = {
		checkoutAttemptId: "00000000-0000-4000-8000-000000000001",
		productId: "00000000-0000-4000-8000-000000000002",
		quantity: 1,
		country: "ES",
		postalCode: "28001",
		customer: {
			firstName: "Test",
			lastName: "Customer",
			email: "test@example.com",
			phone: "+34600000000",
		},
		shippingAddress: {
			addressLine1: "Test 1",
			city: "Madrid",
			province: "Madrid",
		},
	};

	function request(body: string, origin = "http://localhost:3000") {
		return new Request("http://localhost:3000/api/checkout", {
			method: "POST",
			headers: { origin, "content-type": "application/json" },
			body,
		});
	}

	it.each([
		["invalid JSON", "{", "INVALID_JSON"],
		[
			"missing customer",
			JSON.stringify({ ...valid, customer: undefined }),
			"INVALID_CHECKOUT_DETAILS",
		],
		[
			"too many units",
			JSON.stringify({ ...valid, quantity: 3 }),
			"INVALID_CHECKOUT_DETAILS",
		],
		[
			"invalid postal code",
			JSON.stringify({ ...valid, postalCode: "99999" }),
			"INVALID_CHECKOUT_DETAILS",
		],
		[
			"islands",
			JSON.stringify({ ...valid, postalCode: "07001" }),
			"INVALID_CHECKOUT_DETAILS",
		],
		[
			"foreign destination",
			JSON.stringify({ ...valid, country: "FR" }),
			"INVALID_CHECKOUT_DETAILS",
		],
	])("rejects %s without creating an order", async (_name, body, code) => {
		vi.stubEnv("APP_URL", "http://localhost:3000");
		const response = await POST(request(body));
		expect(response.status).toBe(400);
		expect((await response.json()).code).toBe(code);
		expect(startCheckout).not.toHaveBeenCalled();
	});

	it("rejects an untrusted origin before creating an order", async () => {
		vi.stubEnv("APP_URL", "http://localhost:3000");
		const response = await POST(
			request(JSON.stringify(valid), "https://example.com")
		);
		expect(response.status).toBe(403);
		expect((await response.json()).code).toBe("INVALID_ORIGIN");
		expect(startCheckout).not.toHaveBeenCalled();
	});

	it("rejects a request without valid browser credentials", async () => {
		vi.stubEnv("APP_URL", "http://localhost:3000");
		vi.mocked(getCheckoutBrowserSecret).mockResolvedValueOnce(null);
		const response = await POST(request(JSON.stringify(valid)));
		expect(response.status).toBe(409);
		expect((await response.json()).code).toBe("CHECKOUT_NOT_INITIALIZED");
		expect(startCheckout).not.toHaveBeenCalled();
	});

	it("returns the rate limiter response without creating an order", async () => {
		vi.stubEnv("APP_URL", "http://localhost:3000");
		vi.mocked(checkRateLimit).mockResolvedValueOnce(
			new Response(null, { status: 429 })
		);
		const response = await POST(request(JSON.stringify(valid)));
		expect(response.status).toBe(429);
		expect(startCheckout).not.toHaveBeenCalled();
	});

	it.each([
		"SHIPPING_SERVICE_UNAVAILABLE",
		"PAYMENT_SERVICE_UNAVAILABLE",
	] as const)("returns a safe error for %s", async (code) => {
		vi.stubEnv("APP_URL", "http://localhost:3000");
		vi.mocked(getCheckoutBrowserSecret).mockResolvedValueOnce("a".repeat(64));
		vi.mocked(startCheckout).mockRejectedValueOnce(new CheckoutError(code));
		const response = await POST(request(JSON.stringify(valid)));
		expect(response.status).toBe(503);
		expect((await response.json()).code).toBe(code);
	});
});
