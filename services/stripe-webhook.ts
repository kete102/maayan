import "server-only";

import type Stripe from "stripe";
import { z } from "zod";
import { getStripe } from "@/lib/stripe";
import { getSupabase } from "@/lib/supabase/server";
import {
	paymentIntentId,
	verifyStripeSession,
} from "@/services/stripe-session-verification";

type CheckoutEvent = Extract<
	Stripe.Event,
	{ type: "checkout.session.completed" | "checkout.session.expired" }
>;

export async function processStripeCheckoutEvent(event: CheckoutEvent) {
	const supabase = getSupabase();
	const registration = await supabase.rpc("register_stripe_event_attempt", {
		p_event_id: event.id,
		p_event_type: event.type,
	});
	if (registration.error) throw new Error("Failed to register Stripe event");

	try {
		const snapshot = event.data.object;
		const orderId = snapshot.metadata?.order_id;
		if (
			!snapshot.id ||
			typeof orderId !== "string" ||
			!z.uuid().safeParse(orderId).success ||
			snapshot.client_reference_id !== orderId ||
			snapshot.mode !== "payment"
		) {
			throw new Error("Invalid Stripe checkout event");
		}

		const stripe = getStripe();
		const session = await stripe.checkout.sessions.retrieve(
			snapshot.id,
			{},
			{ timeout: 4000, maxNetworkRetries: 0 }
		);
		if (
			session.id !== snapshot.id ||
			snapshot.livemode !== event.livemode ||
			session.amount_total !== snapshot.amount_total ||
			session.currency !== snapshot.currency
		) {
			throw new Error("Stripe session mismatch");
		}

		const verified = await verifyStripeSession(
			session,
			orderId,
			event.livemode
		);
		if (verified.state === "paid") {
			if (
				event.type === "checkout.session.completed" &&
				paymentIntentId(snapshot) !== verified.paymentIntentId
			) {
				throw new Error("Stripe payment intent mismatch");
			}
		} else if (
			verified.state !== "expired" ||
			event.type !== "checkout.session.expired"
		) {
			throw new Error("Stripe checkout state is not final");
		}

		const result = await supabase.rpc("process_stripe_checkout_event", {
			p_event_id: event.id,
			p_event_type: event.type,
			p_order_id: orderId,
			p_session_id: session.id,
			p_amount_total: verified.amount,
			p_currency: verified.currency,
			p_action: verified.state,
			...(verified.paymentIntentId && {
				p_payment_intent_id: verified.paymentIntentId,
			}),
		});
		if (result.error) throw new Error("Failed to process Stripe event");
		return result.data;
	} catch (error) {
		// Store only a generic failure marker; event payloads may contain PII.
		try {
			const failure = await supabase.rpc("record_stripe_event_failure", {
				p_event_id: event.id,
			});
			if (failure.error) {
				console.error("Failed to record Stripe event failure", {
					eventId: event.id,
				});
			}
		} catch {
			console.error("Failed to record Stripe event failure", {
				eventId: event.id,
			});
		}
		throw error;
	}
}
