import { describe, expect, it, vi } from "vitest";
import {
	beginCheckout,
	checkoutCartError,
	CheckoutRequestError,
	clearLegacyCheckoutAttempt,
	isStaleAttemptError,
} from "@/lib/checkout-client";
import type { CheckoutRequest } from "@/schemas/checkout";

const request: CheckoutRequest = {
	checkoutAttemptId: "00000000-0000-4000-8000-000000000001",
	adultConfirmed: true,
	productId: "00000000-0000-4000-8000-000000000002",
	quantity: 1,
	country: "ES",
	postalCode: "28001",
	customer: {
		firstName: "Ana",
		lastName: "Test",
		email: "ana@example.com",
		phone: "+34600000000",
	},
	shippingAddress: {
		addressLine1: "Calle 1",
		addressLine2: "",
		city: "Madrid",
		province: "Madrid",
	},
};

const initialized = () => new Response(null, { status: 204 });

describe("checkout cart", () => {
	it("requires exactly one product and at most two units", () => {
		expect(checkoutCartError([])).not.toBeNull();
		expect(
			checkoutCartError([{ quantity: 1 }, { quantity: 1 }])
		).not.toBeNull();
		expect(checkoutCartError([{ quantity: 3 }])).not.toBeNull();
		expect(checkoutCartError([{ quantity: 0 }])).not.toBeNull();
		expect(checkoutCartError([{ quantity: 2 }])).toBeNull();
	});
});

describe("beginCheckout", () => {
	it("initializes the browser, sends the request and returns the Stripe URL", async () => {
		const send = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(initialized())
			.mockResolvedValueOnce(
				Response.json({ checkoutUrl: "https://checkout.stripe.com/c/pay/test" })
			);
		await expect(beginCheckout(request, send)).resolves.toBe(
			"https://checkout.stripe.com/c/pay/test"
		);
		expect(send.mock.calls[0][0]).toBe("/api/checkout/initialize");
		expect(send.mock.calls[1][0]).toBe("/api/checkout");
		expect(JSON.parse(String(send.mock.calls[1][1]?.body))).toEqual(request);
	});

	it("reports the API error with its code", async () => {
		const send = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(initialized())
			.mockResolvedValueOnce(
				Response.json(
					{ code: "INVALID_DISCOUNT_CODE", error: "Código inválido" },
					{ status: 422 }
				)
			);
		const error = await beginCheckout(request, send).catch((e) => e);
		expect(error).toBeInstanceOf(CheckoutRequestError);
		expect(error.message).toBe("Código inválido");
		expect(error.code).toBe("INVALID_DISCOUNT_CODE");
	});

	it("falls back to a generic message for an unreadable error response", async () => {
		const send = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(initialized())
			.mockResolvedValueOnce(new Response("<html>", { status: 502 }));
		await expect(beginCheckout(request, send)).rejects.toThrow(
			"No se ha podido iniciar la compra."
		);
	});

	it("fails when the browser cannot be initialized, without creating an order", async () => {
		const send = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(new Response(null, { status: 500 }));
		await expect(beginCheckout(request, send)).rejects.toThrow(
			"No se ha podido iniciar la compra."
		);
		expect(send).toHaveBeenCalledTimes(1);
	});

	it("rejects a redirect that is not Stripe Checkout", async () => {
		for (const checkoutUrl of [
			"https://checkout.stripe.com.example.org/pay",
			"http://checkout.stripe.com/pay",
		]) {
			const send = vi
				.fn<typeof fetch>()
				.mockResolvedValueOnce(initialized())
				.mockResolvedValueOnce(Response.json({ checkoutUrl }));
			await expect(beginCheckout(request, send)).rejects.toThrow("verificar");
		}
	});

	it("rejects a response without a checkout URL", async () => {
		const send = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(initialized())
			.mockResolvedValueOnce(Response.json({ ok: true }));
		await expect(beginCheckout(request, send)).rejects.toThrow(
			"No se ha podido recuperar"
		);
	});
});

describe("stale attempts", () => {
	it("recognizes the codes that require a new attempt", () => {
		expect(isStaleAttemptError("CHECKOUT_ATTEMPT_MISMATCH")).toBe(true);
		expect(isStaleAttemptError("CHECKOUT_ATTEMPT_INACTIVE")).toBe(true);
		expect(isStaleAttemptError("INVALID_DISCOUNT_CODE")).toBe(false);
		expect(isStaleAttemptError(undefined)).toBe(false);
	});
});

describe("legacy attempt cleanup", () => {
	it("removes the old attempt from every storage", () => {
		const removed: string[] = [];
		const storage = {
			removeItem: (key: string) => removed.push(key),
		} as unknown as Storage;
		clearLegacyCheckoutAttempt(
			() => storage,
			() => storage
		);
		expect(removed).toEqual([
			"maayan_checkout_attempt_v1",
			"maayan_checkout_attempt_v1",
		]);
	});

	it("survives storages that throw when acquired or used, and still clears the others", () => {
		const removed: string[] = [];
		const working = {
			removeItem: (key: string) => removed.push(key),
		} as unknown as Storage;
		const failing = {
			removeItem: () => {
				throw new Error("blocked");
			},
		} as unknown as Storage;
		expect(() =>
			clearLegacyCheckoutAttempt(
				() => {
					throw new DOMException("denied", "SecurityError");
				},
				() => failing,
				() => working
			)
		).not.toThrow();
		expect(removed).toEqual(["maayan_checkout_attempt_v1"]);
	});
});
