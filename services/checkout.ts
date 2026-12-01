import "server-only";

import type { CheckoutRequest } from "@/schemas/checkout";
import {
	attachCheckoutSession,
	createCheckoutOrder,
	getCheckoutAttemptShipping,
} from "@/services/orders";
import { getShippingQuote } from "@/services/shipping";
import { getOrCreateStripeCheckoutSession } from "@/services/stripe-checkout";
import { mapStripeCheckoutError } from "@/errors/stripe-checkout";

type StartCheckoutInput = {
	request: CheckoutRequest;
	browserSecret: string;
};

export async function startCheckout({
	request,
	browserSecret,
}: StartCheckoutInput) {
	// An authenticated retry must retain its original price and remain
	// recoverable when the shipping provider is temporarily unavailable.
	let shippingCents = await getCheckoutAttemptShipping({
		checkoutAttemptId: request.checkoutAttemptId,
		browserSecret,
	});
	if (shippingCents === null) {
		const shipping = await getShippingQuote({
			country: request.country,
			postalCode: request.postalCode,
			quantity: request.quantity,
		});
		shippingCents = shipping.pricing.totalPriceCents;
	}

	// 2. Create or recover the order
	const { order } = await createCheckoutOrder({
		request,
		browserSecret,
		shippingCents,
	});

	// 3. Create or recover the Stripe session
	let session: Awaited<ReturnType<typeof getOrCreateStripeCheckoutSession>>;
	try {
		session = await getOrCreateStripeCheckoutSession(order);
	} catch (error) {
		throw mapStripeCheckoutError(error);
	}

	// 4. Persist the Stripe session
	await attachCheckoutSession({
		orderId: order.order_id,
		sessionId: session.sessionId,
		expiresAt: session.expiresAt,
	});

	// 5. Return checkout information
	return {
		orderId: order.order_id,
		checkoutUrl: session.checkoutUrl,
		expiresAt: session.expiresAt,
	};
}
