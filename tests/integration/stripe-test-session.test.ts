import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getStripe } from "@/lib/stripe";
import type { CheckoutOrder } from "@/schemas/checkout";
import { createStripeCheckoutSession } from "@/services/stripe-checkout";
import { verifyStripeSession } from "@/services/stripe-session-verification";

const enabled = process.env.RUN_REAL_STRIPE_TEST_SESSION === "1";
const fixtureOrderId = randomUUID();
let fixtureSessionId: string | null = null;
let creationStarted = false;

describe.skipIf(!enabled)("Stripe test-mode checkout session", () => {
	beforeAll(async () => {
		if (!/^sk_test_/.test(process.env.STRIPE_SECRET_KEY ?? ""))
			throw new Error("An explicit Stripe test key is required");
		if (
			!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(
				process.env.APP_URL ?? ""
			)
		)
			throw new Error("A local application URL is required");
		const endpoints = await getStripe().webhookEndpoints.list({ limit: 100 });
		if (
			endpoints.has_more ||
			endpoints.data.some(
				(endpoint) =>
					endpoint.status === "enabled" &&
					!endpoint.livemode &&
					(endpoint.enabled_events.includes("*") ||
						endpoint.enabled_events.some((event) =>
							event.startsWith("checkout.session.")
						))
			)
		) {
			throw new Error(
				"Enabled test checkout webhooks must be reviewed before creating Stripe fixtures"
			);
		}
	});

	afterAll(async () => {
		if (!fixtureSessionId) {
			if (creationStarted)
				console.warn(
					`A Stripe test session may require investigation for fixture order ${fixtureOrderId}`
				);
			return;
		}
		const stripe = getStripe();
		const session = await stripe.checkout.sessions.retrieve(fixtureSessionId);
		if (
			session.livemode ||
			session.metadata?.order_id !== fixtureOrderId ||
			session.client_reference_id !== fixtureOrderId
		)
			throw new Error("Unexpected Stripe fixture; refusing to alter it");
		if (session.status === "open")
			await stripe.checkout.sessions.expire(fixtureSessionId);
	});

	it("creates a card-only session with server totals and safely expires it without payment", async () => {
		const expiresAt = new Date(Date.now() + 35 * 60 * 1000).toISOString();
		const order: CheckoutOrder = {
			order_id: fixtureOrderId,
			product_id: randomUUID(),
			product_name: "MAAYAN checkout integration test",
			quantity: 1,
			unit_price_cents: 3300,
			subtotal_cents: 3300,
			discount_cents: 0,
			shipping_cents: 472,
			total_cents: 3772,
			currency: "eur",
			reservation_id: randomUUID(),
			expires_at: expiresAt,
			stripe_checkout_session_id: null,
			stripe_session_expires_at: expiresAt,
			reused: false,
			customer_email: "checkout-test@example.test",
		};
		creationStarted = true;
		const created = await createStripeCheckoutSession({ order });
		fixtureSessionId = created.sessionId;
		const stripe = getStripe();
		const session = await stripe.checkout.sessions.retrieve(created.sessionId);
		expect(session.livemode).toBe(false);
		expect(session.status).toBe("open");
		expect(session.payment_status).toBe("unpaid");
		expect(session.amount_total).toBe(order.total_cents);
		expect(session.currency).toBe("eur");
		expect(session.payment_method_types).toEqual(["card"]);
		expect(session.allow_promotion_codes).toBe(false);
		expect(session.metadata?.order_id).toBe(fixtureOrderId);
		expect(session.client_reference_id).toBe(fixtureOrderId);
		const expired = await stripe.checkout.sessions.expire(created.sessionId);
		expect(await verifyStripeSession(expired, fixtureOrderId, false)).toEqual({
			state: "expired",
			amount: 3772,
			currency: "eur",
			paymentIntentId: null,
		});
	}, 30000);
});
