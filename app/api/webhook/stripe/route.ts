import { getStripeWebhookEnv } from "@/config/env/server";
import { getStripe } from "@/lib/stripe";
import { processStripeCheckoutEvent } from "@/services/stripe-webhook";

export const runtime = "nodejs";

export async function POST(request: Request) {
	const signature = request.headers.get("stripe-signature");
	let secret: string;
	try {
		secret = getStripeWebhookEnv().stripeWebhookSecret;
	} catch {
		return new Response(null, { status: 503 });
	}
	if (!signature) return new Response(null, { status: 400 });

	let stripe: ReturnType<typeof getStripe>;
	try {
		stripe = getStripe();
	} catch {
		return new Response(null, { status: 503 });
	}

	const body = await request.text();
	let event: ReturnType<typeof stripe.webhooks.constructEvent>;
	try {
		event = stripe.webhooks.constructEvent(body, signature, secret);
	} catch {
		return new Response(null, { status: 400 });
	}

	if (
		event.type === "checkout.session.completed" ||
		event.type === "checkout.session.expired"
	) {
		try {
			const status = await processStripeCheckoutEvent(event);
			if (status === "pending_refund") {
				console.error("Stripe payment requires manual refund", {
					eventId: event.id,
				});
			}
			return new Response(null, { status: 200 });
		} catch {
			console.error("Stripe webhook processing failed", {
				eventId: event.id,
				type: event.type,
			});
			return new Response(null, { status: 503 });
		}
	}

	// Async methods are not enabled; do not silently acknowledge them if they
	// are accidentally turned on in Stripe.
	if (
		event.type === "checkout.session.async_payment_succeeded" ||
		event.type === "checkout.session.async_payment_failed"
	) {
		return new Response(null, { status: 503 });
	}

	return new Response(null, { status: 200 });
}
