import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hashCheckoutRequest } from "@/lib/checkout-request-hash";
import { checkoutRequestSchema } from "@/schemas/checkout";

const request = checkoutRequestSchema.parse({
	checkoutAttemptId: "00000000-0000-4000-8000-000000000010",
	adultConfirmed: true,
	productId: "00000000-0000-4000-8000-000000000001",
	quantity: 1,
	country: "ES",
	postalCode: "28001",
	customer: {
		firstName: "Ana",
		lastName: "García",
		email: "ana@example.com",
		phone: "600000000",
	},
	shippingAddress: {
		addressLine1: "Calle 1",
		city: "Madrid",
		province: "Madrid",
	},
});

beforeEach(() => vi.stubEnv("CHECKOUT_REQUEST_HASH_SECRET", "test-secret"));
afterEach(() => vi.unstubAllEnvs());

describe("checkout request hash", () => {
	it("is stable for identical requests", () => {
		expect(hashCheckoutRequest(request)).toBe(hashCheckoutRequest(request));
		expect(hashCheckoutRequest(request)).toMatch(/^[a-f0-9]{64}$/);
	});

	it("changes when the dedication is added or edited so a retry cannot reuse another order", () => {
		const none = hashCheckoutRequest(request);
		const first = hashCheckoutRequest({ ...request, dedication: "Para Ana" });
		const second = hashCheckoutRequest({ ...request, dedication: "Para Luis" });
		expect(new Set([none, first, second]).size).toBe(3);
	});
});
