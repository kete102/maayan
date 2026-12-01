import "server-only";

import Stripe from "stripe";
import { CheckoutError } from "@/errors/checkout";

export function mapStripeCheckoutError(error: unknown): CheckoutError {
	if (
		error instanceof Stripe.errors.StripeConnectionError ||
		error instanceof Stripe.errors.StripeAPIError ||
		error instanceof Stripe.errors.StripeRateLimitError
	) {
		return new CheckoutError("PAYMENT_SERVICE_UNAVAILABLE", { cause: error });
	}

	return new CheckoutError("CHECKOUT_FAILED", {
		cause: error,
	});
}
