import "server-only";

import type Stripe from "stripe";
import { getStripe } from "@/lib/stripe";

type SessionAmounts = {
	amount: number;
	currency: "eur";
};

export type VerifiedSession =
	| (SessionAmounts & { state: "paid"; paymentIntentId: string })
	| (SessionAmounts & { state: "expired"; paymentIntentId: null })
	| { state: "open" }
	| { state: "unconfirmed" };

export class StripeSessionInconsistentError extends Error {}

export function paymentIntentId(
	session: Stripe.Checkout.Session
): string | null {
	return typeof session.payment_intent === "string"
		? session.payment_intent
		: (session.payment_intent?.id ?? null);
}

/** Verify the current state from Stripe, not a local clock or a redirect. */
export async function verifyStripeSession(
	session: Stripe.Checkout.Session,
	orderId: string,
	livemode: boolean
): Promise<VerifiedSession> {
	if (
		session.metadata?.order_id !== orderId ||
		session.client_reference_id !== orderId ||
		session.mode !== "payment" ||
		session.livemode !== livemode ||
		!Number.isSafeInteger(session.amount_total) ||
		!session.amount_total ||
		session.amount_total < 0 ||
		session.currency !== "eur"
	)
		throw new StripeSessionInconsistentError("Stripe session mismatch");

	const intentId = paymentIntentId(session);
	if (session.status === "complete" && session.payment_status === "paid") {
		if (!intentId)
			throw new StripeSessionInconsistentError("Stripe payment intent missing");
		const intent = await getStripe().paymentIntents.retrieve(
			intentId,
			{},
			{ timeout: 4000, maxNetworkRetries: 0 }
		);
		if (
			intent.id !== intentId ||
			intent.status !== "succeeded" ||
			intent.amount !== session.amount_total ||
			intent.amount_received !== session.amount_total ||
			intent.currency !== session.currency ||
			intent.metadata.order_id !== orderId ||
			intent.livemode !== livemode
		)
			throw new StripeSessionInconsistentError(
				"Stripe payment intent mismatch"
			);
		return {
			state: "paid",
			amount: session.amount_total,
			currency: "eur",
			paymentIntentId: intentId,
		};
	}

	if (session.status === "expired" && session.payment_status === "unpaid") {
		if (intentId) {
			const intent = await getStripe().paymentIntents.retrieve(
				intentId,
				{},
				{ timeout: 4000, maxNetworkRetries: 0 }
			);
			if (
				intent.id !== intentId ||
				intent.amount !== session.amount_total ||
				intent.currency !== session.currency ||
				intent.metadata.order_id !== orderId ||
				intent.livemode !== livemode
			)
				throw new StripeSessionInconsistentError(
					"Stripe payment intent mismatch"
				);
			if (intent.status !== "canceled") return { state: "unconfirmed" };
		}
		return {
			state: "expired",
			amount: session.amount_total,
			currency: "eur",
			paymentIntentId: null,
		};
	}

	if (session.status === "open" && session.payment_status === "unpaid")
		return { state: "open" };
	return { state: "unconfirmed" };
}
