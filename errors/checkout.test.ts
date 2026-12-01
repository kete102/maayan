import { describe, expect, it } from "vitest";
import {
	CHECKOUT_ERRORS,
	CheckoutError,
	type CheckoutErrorCode,
} from "@/errors/checkout";

describe("CheckoutError", () => {
	it("should extend the native Error class", () => {
		const error = new CheckoutError("CHECKOUT_FAILED");

		expect(error).toBeInstanceOf(Error);
		expect(error).toBeInstanceOf(CheckoutError);
		expect(error.name).toBe("CheckoutError");
	});

	it.each(Object.keys(CHECKOUT_ERRORS) as CheckoutErrorCode[])(
		"should resolve the correct definition for %s",
		(code) => {
			const error = new CheckoutError(code);
			const definition = CHECKOUT_ERRORS[code];

			expect(error.code).toBe(code);
			expect(error.status).toBe(definition.status);
			expect(error.message).toBe(definition.message);
		}
	);

	it("should preserve the original error as its cause", () => {
		const cause = new Error("Database connection failed");

		const error = new CheckoutError("CHECKOUT_FAILED", {
			cause,
		});

		expect(error.cause).toBe(cause);
	});

	it("should not expose the original error in its message", () => {
		const cause = new Error("Sensitive internal information");

		const error = new CheckoutError("CHECKOUT_FAILED", {
			cause,
		});

		expect(error.message).not.toContain(cause.message);
	});

	it("should support errors without a cause", () => {
		const error = new CheckoutError("INSUFFICIENT_STOCK");

		expect(error.cause).toBeUndefined();
	});
});
