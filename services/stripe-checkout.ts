import "server-only";

import { getStripe } from "@/lib/stripe";
import type { CheckoutOrder } from "@/schemas/checkout";
import { getStripeCheckoutEnv } from "@/config/env/server";

type CreateStripeCheckoutInput = {
	order: CheckoutOrder;
};

export async function createStripeCheckoutSession({
	order,
}: CreateStripeCheckoutInput) {
	const stripe = getStripe();

	const appUrl = process.env.APP_URL;
	const couponId =
		order.discount_cents > 0
			? getStripeCheckoutEnv().stripeWaitlistCouponID
			: undefined;

	if (!appUrl) {
		throw new Error("Missing APP_URL");
	}

	if (order.discount_cents > 0) {
		throw new Error("Missing Stripe waitlist coupon");
	}

	const expiresAt = Math.floor(
		new Date(order.stripe_session_expires_at).getTime() / 1000
	);

	const session = await stripe.checkout.sessions.create(
		{
			mode: "payment",
			ui_mode: "hosted_page",
			allowed_payment_method_types: ["card"],
			allow_promotion_codes: false,
			customer_email: order.customer_email,

			client_reference_id: order.order_id,

			metadata: {
				order_id: order.order_id,
			},

			payment_intent_data: {
				receipt_email: order.customer_email,
				metadata: {
					order_id: order.order_id,
				},
			},

			line_items: [
				{
					price_data: {
						currency: order.currency,
						product_data: {
							name: order.product_name,
						},
						unit_amount: order.unit_price_cents,
					},
					quantity: order.quantity,
				},
			],

			shipping_options: [
				{
					shipping_rate_data: {
						type: "fixed_amount",
						display_name: "Correos — Envío estándar",
						fixed_amount: {
							amount: order.shipping_cents,
							currency: order.currency,
						},
					},
				},
			],

			...(couponId
				? {
						discounts: [
							{
								coupon: couponId,
							},
						],
					}
				: {}),

			expires_at: expiresAt,

			success_url:
				`${appUrl}/checkout/success` + "?session_id={CHECKOUT_SESSION_ID}",

			cancel_url: `${appUrl}/checkout/cancel`,
		},
		{
			idempotencyKey: `checkout:${order.order_id}`,
		}
	);

	if (!session.url) {
		throw new Error("Stripe checkout URL is missing");
	}

	if (
		session.amount_total !== order.total_cents ||
		session.currency !== order.currency
	) {
		throw new Error("Stripe checkout amount mismatch");
	}

	return {
		sessionId: session.id,
		checkoutUrl: session.url,
		expiresAt: session.expires_at,
	};
}

export async function retrieveStripeCheckoutSession(sessionId: string) {
	const stripe = getStripe();

	return stripe.checkout.sessions.retrieve(sessionId);
}

export async function getOrCreateStripeCheckoutSession(order: CheckoutOrder) {
	if (!order.stripe_checkout_session_id) {
		return createStripeCheckoutSession({ order });
	}

	const session = await retrieveStripeCheckoutSession(
		order.stripe_checkout_session_id
	);

	if (
		session.metadata?.order_id !== order.order_id ||
		session.amount_total !== order.total_cents ||
		session.currency !== order.currency
	) {
		throw new Error("Stripe checkout session mismatch");
	}

	if (session.status !== "open") {
		throw new Error(`Checkout session is ${session.status}`);
	}

	if (!session.url) {
		throw new Error("Stripe checkout URL is missing");
	}

	return {
		sessionId: session.id,
		checkoutUrl: session.url,
		expiresAt: session.expires_at,
	};
}
