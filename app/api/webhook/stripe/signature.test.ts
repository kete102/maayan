import Stripe from "stripe";
import { afterEach, describe, expect, it, vi } from "vitest";

const { processEvent } = vi.hoisted(() => ({ processEvent: vi.fn() }));
vi.mock("@/services/stripe-webhook", () => ({
	processStripeCheckoutEvent: processEvent,
}));
vi.mock("@/lib/stripe", async () => {
	const { default: StripeClient } = await import("stripe");
	const stripe = new StripeClient("sk_test_signature_only");
	return { getStripe: () => stripe };
});

import { POST } from "@/app/api/webhook/stripe/route";

afterEach(() => vi.unstubAllEnvs());

describe("Stripe webhook signature", () => {
	it("accepts a genuine signature for the exact raw payload", async () => {
		const secret = "whsec_test_secret";
		vi.stubEnv("STRIPE_WEBHOOK_SECRET", secret);
		const body = JSON.stringify({
			id: "evt_signature_test",
			type: "checkout.session.completed",
			data: { object: {} },
		});
		const stripe = new Stripe("sk_test_signature_only");
		const signature = stripe.webhooks.generateTestHeaderString({
			payload: body,
			secret,
		});
		processEvent.mockResolvedValueOnce("paid");
		const response = await POST(
			new Request("https://example.test/api/webhook/stripe", {
				method: "POST",
				headers: { "stripe-signature": signature },
				body,
			})
		);
		expect(response.status).toBe(200);
		expect(processEvent).toHaveBeenCalledOnce();
	});

	it("rejects a signature when the raw payload was changed", async () => {
		const secret = "whsec_test_secret";
		vi.stubEnv("STRIPE_WEBHOOK_SECRET", secret);
		const body = JSON.stringify({
			id: "evt_signature_test",
			type: "checkout.session.completed",
			data: { object: {} },
		});
		const stripe = new Stripe("sk_test_signature_only");
		const signature = stripe.webhooks.generateTestHeaderString({
			payload: body,
			secret,
		});
		const response = await POST(
			new Request("https://example.test/api/webhook/stripe", {
				method: "POST",
				headers: { "stripe-signature": signature },
				body: `${body} `,
			})
		);
		expect(response.status).toBe(400);
		expect(processEvent).not.toHaveBeenCalled();
	});
});
