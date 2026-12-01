import { createHmac } from "node:crypto";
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

	it("keeps the pre-dedication hash for requests without one, so older orders can be resumed", () => {
		const legacyPayload = {
			version: 2,
			productId: request.productId,
			quantity: request.quantity,
			country: request.country,
			postalCode: request.postalCode,
			discountCode: null,
			customer: {
				firstName: request.customer.firstName,
				lastName: request.customer.lastName,
				email: request.customer.email,
				phone: request.customer.phone,
			},
			shippingAddress: {
				addressLine1: request.shippingAddress.addressLine1,
				addressLine2: null,
				city: request.shippingAddress.city,
				province: request.shippingAddress.province,
			},
		};
		const legacyHash = createHmac("sha256", "test-secret")
			.update(JSON.stringify(legacyPayload))
			.digest("hex");
		expect(hashCheckoutRequest(request)).toBe(legacyHash);
		expect(
			hashCheckoutRequest({ ...request, dedication: "Para Ana" })
		).not.toBe(legacyHash);
	});
});
