import { describe, expect, it } from "vitest";
import {
	CHECKOUT_ERRORS,
	CheckoutError,
	type CheckoutErrorCode,
} from "@/errors/checkout";
import { checkoutErrorResponse } from "@/lib/checkout-error-response";

describe("checkoutErrorResponse", () => {
	it.each(Object.keys(CHECKOUT_ERRORS) as CheckoutErrorCode[])(
		"should return the correct HTTP response for %s",
		async (code) => {
			const error = new CheckoutError(code);
			const response = checkoutErrorResponse(error);
			const body = await response.json();

			expect(response.status).toBe(error.status);
			expect(body).toEqual({
				code: error.code,
				error: error.message,
			});
		}
	);

	it("should return a generic response for unexpected errors", async () => {
		const error = new Error("Database connection failed");

		const response = checkoutErrorResponse(error);
		const body = await response.json();

		expect(response.status).toBe(500);
		expect(body).toEqual({
			code: "CHECKOUT_FAILED",
			error: CHECKOUT_ERRORS.CHECKOUT_FAILED.message,
		});
	});

	it("should not expose internal error details", async () => {
		const cause = new Error("Sensitive internal information");

		const error = new CheckoutError("CHECKOUT_FAILED", {
			cause,
		});

		const response = checkoutErrorResponse(error);
		const body = await response.text();

		expect(body).not.toContain(cause.message);
		expect(body).not.toContain("stack");
		expect(body).not.toContain("cause");
	});

	it("should prevent response caching", () => {
		const error = new CheckoutError("INSUFFICIENT_STOCK");
		const response = checkoutErrorResponse(error);

		expect(response.headers.get("Cache-Control")).toBe("no-store");
	});

	it("should return a JSON content type", () => {
		const error = new CheckoutError("INVALID_DISCOUNT_CODE");
		const response = checkoutErrorResponse(error);

		expect(response.headers.get("Content-Type")).toContain("application/json");
	});

	it.each([null, undefined, "Unexpected error", {}, 42])(
		"should safely handle non-Error values",
		async (source) => {
			const response = checkoutErrorResponse(source);
			const body = await response.json();

			expect(response.status).toBe(500);
			expect(body.code).toBe("CHECKOUT_FAILED");
			expect(body.error).toBe(CHECKOUT_ERRORS.CHECKOUT_FAILED.message);
		}
	);
});
