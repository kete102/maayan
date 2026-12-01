import Stripe from "stripe";
import { describe, expect, it } from "vitest";
import { CheckoutError } from "@/errors/checkout";
import { mapStripeCheckoutError } from "@/errors/stripe-checkout";

describe("mapStripeCheckoutError", () => {
	it.each([
		[
			"connection error",
			new Stripe.errors.StripeConnectionError({
				message: "Connection failed",
			}),
		],
		[
			"API error",
			new Stripe.errors.StripeAPIError({
				message: "Internal Stripe error",
			}),
		],
		[
			"rate limit error",
			new Stripe.errors.StripeRateLimitError({
				message: "Too many requests",
			}),
		],
	])("should map %s to service unavailable", (_, source) => {
		const error = mapStripeCheckoutError(source);

		expect(error).toBeInstanceOf(CheckoutError);
		expect(error.code).toBe("PAYMENT_SERVICE_UNAVAILABLE");
		expect(error.status).toBe(503);
		expect(error.cause).toBe(source);
	});

	it.each([
		[
			"authentication error",
			new Stripe.errors.StripeAuthenticationError({
				message: "Invalid API key",
			}),
		],
		[
			"permission error",
			new Stripe.errors.StripePermissionError({
				message: "Permission denied",
			}),
		],
		[
			"invalid request error",
			new Stripe.errors.StripeInvalidRequestError({
				message: "Invalid request parameters",
			}),
		],
		[
			"idempotency error",
			new Stripe.errors.StripeIdempotencyError({
				message: "Idempotency key conflict",
			}),
		],
	])("should map %s to an internal error", (_, source) => {
		const error = mapStripeCheckoutError(source);

		expect(error).toBeInstanceOf(CheckoutError);
		expect(error.code).toBe("CHECKOUT_FAILED");
		expect(error.status).toBe(500);
		expect(error.cause).toBe(source);
	});

	it.each([
		new Error("Unexpected error"),
		"Unknown error",
		null,
		undefined,
		{},
	])("should handle unknown errors safely", (source) => {
		const error = mapStripeCheckoutError(source);

		expect(error.code).toBe("CHECKOUT_FAILED");
		expect(error.status).toBe(500);
		expect(error.cause).toBe(source);
	});

	it("should not expose sensitive Stripe error details", () => {
		const source = new Stripe.errors.StripeAuthenticationError({
			message: "Sensitive authentication information",
		});

		const error = mapStripeCheckoutError(source);

		expect(error.message).not.toContain(source.message);
		expect(error.cause).toBe(source);
	});
});
