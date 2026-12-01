import "server-only";

import { CheckoutError, type CheckoutErrorCode } from "@/errors/checkout";

type SupabaseError = {
	code: string;
	message: string;
};

const SUPABASE_CHECKOUT_ERRORS: ReadonlyMap<string, CheckoutErrorCode> =
	new Map([
		["Product is unavailable", "PRODUCT_UNAVAILABLE"],
		["Insufficient stock", "INSUFFICIENT_STOCK"],
		["Invalid discount code", "INVALID_DISCOUNT_CODE"],
		["Discount code expired", "DISCOUNT_CODE_EXPIRED"],
		["Discount code already used", "DISCOUNT_CODE_USED"],
		["Discount code already reserved", "DISCOUNT_CODE_RESERVED"],
		["Checkout attempt payload mismatch", "CHECKOUT_ATTEMPT_MISMATCH"],
		["Checkout attempt is no longer active", "CHECKOUT_ATTEMPT_INACTIVE"],
		["Invalid checkout credentials", "INVALID_CHECKOUT_CREDENTIALS"],
	]);

export function mapSupabaseCheckoutError(error: SupabaseError): CheckoutError {
	if (error.code !== "P0001") {
		return new CheckoutError("CHECKOUT_FAILED", {
			cause: error,
		});
	}

	const code = SUPABASE_CHECKOUT_ERRORS.get(error.message);

	return new CheckoutError(code ?? "CHECKOUT_FAILED", {
		cause: error,
	});
}
