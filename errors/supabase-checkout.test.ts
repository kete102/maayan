import { describe, expect, it } from "vitest";
import { CheckoutError } from "@/errors/checkout";
import { mapSupabaseCheckoutError } from "@/errors/supabase-checkout";

describe("mapSupabaseCheckoutError", () => {
	it.each([
		["Product is unavailable", "PRODUCT_UNAVAILABLE", 404],
		["Insufficient stock", "INSUFFICIENT_STOCK", 409],
		["Invalid discount code", "INVALID_DISCOUNT_CODE", 422],
		["Discount code expired", "DISCOUNT_CODE_EXPIRED", 422],
		["Discount code already used", "DISCOUNT_CODE_USED", 409],
		["Discount code already reserved", "DISCOUNT_CODE_RESERVED", 409],
		["Checkout attempt payload mismatch", "CHECKOUT_ATTEMPT_MISMATCH", 409],
		["Checkout attempt is no longer active", "CHECKOUT_ATTEMPT_INACTIVE", 409],
		["Invalid checkout credentials", "INVALID_CHECKOUT_CREDENTIALS", 403],
	])("should map '%s' to %s", (message, expectedCode, expectedStatus) => {
		const source = {
			code: "P0001",
			message,
		};

		const error = mapSupabaseCheckoutError(source);

		expect(error).toBeInstanceOf(CheckoutError);
		expect(error.code).toBe(expectedCode);
		expect(error.status).toBe(expectedStatus);
		expect(error.cause).toBe(source);
	});

	it.each([
		"Invalid checkout parameters",
		"Invalid customer details",
		"Invalid shipping address",
		"Invalid order total",
		"Invalid discount amount",
		"Invalid order discount",
		"Checkout order not found",
		"Active stock reservation not found",
		"Active discount reservation not found",
		"Order already has a checkout session",
		"Unknown database exception",
	])("should treat '%s' as an internal error", (message) => {
		const error = mapSupabaseCheckoutError({
			code: "P0001",
			message,
		});

		expect(error.code).toBe("CHECKOUT_FAILED");
		expect(error.status).toBe(500);
	});

	it.each([
		"23505", // Unique violation
		"23503", // Foreign key violation
		"23514", // Check violation
		"42501", // Insufficient privilege
		"08006", // Connection failure
	])("should not map unexpected SQLSTATE %s", (code) => {
		const error = mapSupabaseCheckoutError({
			code,
			message: "Insufficient stock",
		});

		expect(error.code).toBe("CHECKOUT_FAILED");
		expect(error.status).toBe(500);
	});

	it("should require an exact message match", () => {
		const error = mapSupabaseCheckoutError({
			code: "P0001",
			message: "Insufficient stock for product",
		});

		expect(error.code).toBe("CHECKOUT_FAILED");
	});

	it("should preserve unexpected errors as their cause", () => {
		const source = {
			code: "42501",
			message: "Permission denied for table orders",
		};

		const error = mapSupabaseCheckoutError(source);

		expect(error.cause).toBe(source);
		expect(error.message).not.toContain(source.message);
	});
});
