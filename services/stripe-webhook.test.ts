import type Stripe from "stripe";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { rpc, retrieveSession, retrieveIntent } = vi.hoisted(() => ({
	rpc: vi.fn(),
	retrieveSession: vi.fn(),
	retrieveIntent: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({ getSupabase: () => ({ rpc }) }));
vi.mock("@/lib/stripe", () => ({
	getStripe: () => ({
		checkout: { sessions: { retrieve: retrieveSession } },
		paymentIntents: { retrieve: retrieveIntent },
	}),
}));

import { processStripeCheckoutEvent } from "@/services/stripe-webhook";

type CheckoutEvent = Extract<
	Stripe.Event,
	{ type: "checkout.session.completed" | "checkout.session.expired" }
>;
const orderId = "00000000-0000-4000-8000-000000000001";
const session = {
	id: "cs_test_123",
	metadata: { order_id: orderId },
	client_reference_id: orderId,
	mode: "payment",
	livemode: false,
	amount_total: 3772,
	currency: "eur",
	status: "complete",
	payment_status: "paid",
	payment_intent: "pi_test_123",
};
const intent = {
	id: "pi_test_123",
	status: "succeeded",
	amount: 3772,
	amount_received: 3772,
	currency: "eur",
	metadata: { order_id: orderId },
	livemode: false,
};

function event(
	type: CheckoutEvent["type"],
	snapshot: object = session
): CheckoutEvent {
	return {
		id: "evt_test_123",
		type,
		livemode: false,
		data: { object: snapshot },
	} as CheckoutEvent;
}

beforeEach(() => {
	rpc.mockReset().mockResolvedValue({ data: "paid", error: null });
	retrieveSession.mockReset().mockResolvedValue(session);
	retrieveIntent.mockReset().mockResolvedValue(intent);
});

describe("Stripe checkout webhook processing", () => {
	it("verifies a confirmed payment before the transactional RPC", async () => {
		expect(
			await processStripeCheckoutEvent(event("checkout.session.completed"))
		).toBe("paid");
		expect(rpc).toHaveBeenNthCalledWith(1, "register_stripe_event_attempt", {
			p_event_id: "evt_test_123",
			p_event_type: "checkout.session.completed",
		});
		expect(retrieveSession).toHaveBeenCalledWith(
			"cs_test_123",
			{},
			{ timeout: 4000, maxNetworkRetries: 0 }
		);
		expect(retrieveIntent).toHaveBeenCalledWith(
			"pi_test_123",
			{},
			{ timeout: 4000, maxNetworkRetries: 0 }
		);
		expect(rpc).toHaveBeenNthCalledWith(2, "process_stripe_checkout_event", {
			p_event_id: "evt_test_123",
			p_event_type: "checkout.session.completed",
			p_order_id: orderId,
			p_session_id: "cs_test_123",
			p_amount_total: 3772,
			p_currency: "eur",
			p_action: "paid",
			p_payment_intent_id: "pi_test_123",
		});
	});

	it("releases only a currently expired unpaid session without a pending intent", async () => {
		const expired = {
			...session,
			status: "expired",
			payment_status: "unpaid",
			payment_intent: null,
		};
		retrieveSession.mockResolvedValue(expired);
		await processStripeCheckoutEvent(
			event("checkout.session.expired", expired)
		);
		expect(rpc).toHaveBeenLastCalledWith(
			"process_stripe_checkout_event",
			expect.objectContaining({ p_action: "expired" })
		);
		expect(retrieveIntent).not.toHaveBeenCalled();
	});

	it("handles an expired event received after the session was paid", async () => {
		const snapshot = {
			...session,
			status: "expired",
			payment_status: "unpaid",
			payment_intent: null,
		};
		await processStripeCheckoutEvent(
			event("checkout.session.expired", snapshot)
		);
		expect(rpc).toHaveBeenLastCalledWith(
			"process_stripe_checkout_event",
			expect.objectContaining({
				p_action: "paid",
				p_payment_intent_id: "pi_test_123",
			})
		);
	});

	it.each([
		["unpaid completed session", { ...session, payment_status: "unpaid" }],
		["open session", { ...session, status: "open", payment_status: "unpaid" }],
		["different amount", { ...session, amount_total: 1 }],
		["different currency", { ...session, currency: "usd" }],
		[
			"different order",
			{
				...session,
				metadata: { order_id: "00000000-0000-4000-8000-000000000002" },
			},
		],
		["different environment", { ...session, livemode: true }],
	])("does not process %s", async (_name, current) => {
		retrieveSession.mockResolvedValue(current);
		await expect(
			processStripeCheckoutEvent(event("checkout.session.completed"))
		).rejects.toThrow();
		expect(rpc).toHaveBeenLastCalledWith("record_stripe_event_failure", {
			p_event_id: "evt_test_123",
		});
		expect(rpc).not.toHaveBeenCalledWith(
			"process_stripe_checkout_event",
			expect.anything()
		);
	});

	it.each([
		["unconfirmed", { ...intent, status: "processing" }],
		["wrong amount", { ...intent, amount_received: 1 }],
		["wrong currency", { ...intent, currency: "usd" }],
		["wrong order", { ...intent, metadata: { order_id: "other" } }],
		["wrong environment", { ...intent, livemode: true }],
	])("rejects a PaymentIntent with %s", async (_name, current) => {
		retrieveIntent.mockResolvedValue(current);
		await expect(
			processStripeCheckoutEvent(event("checkout.session.completed"))
		).rejects.toThrow();
		expect(rpc).toHaveBeenLastCalledWith("record_stripe_event_failure", {
			p_event_id: "evt_test_123",
		});
	});

	it("does not release an expired session with an uncertain PaymentIntent", async () => {
		const expired = { ...session, status: "expired", payment_status: "unpaid" };
		retrieveSession.mockResolvedValue(expired);
		retrieveIntent.mockResolvedValue({ ...intent, status: "processing" });
		await expect(
			processStripeCheckoutEvent(event("checkout.session.expired", expired))
		).rejects.toThrow();
		expect(rpc).not.toHaveBeenCalledWith(
			"process_stripe_checkout_event",
			expect.anything()
		);
	});

	it("releases an expired session with a verified cancelled PaymentIntent", async () => {
		const expired = { ...session, status: "expired", payment_status: "unpaid" };
		retrieveSession.mockResolvedValue(expired);
		retrieveIntent.mockResolvedValue({ ...intent, status: "canceled" });
		await processStripeCheckoutEvent(
			event("checkout.session.expired", expired)
		);
		expect(rpc).toHaveBeenLastCalledWith(
			"process_stripe_checkout_event",
			expect.objectContaining({ p_action: "expired" })
		);
	});

	it("rejects an expired session with a mismatched cancelled PaymentIntent", async () => {
		const expired = { ...session, status: "expired", payment_status: "unpaid" };
		retrieveSession.mockResolvedValue(expired);
		retrieveIntent.mockResolvedValue({
			...intent,
			status: "canceled",
			metadata: { order_id: "other" },
		});
		await expect(
			processStripeCheckoutEvent(event("checkout.session.expired", expired))
		).rejects.toThrow();
		expect(rpc).not.toHaveBeenCalledWith(
			"process_stripe_checkout_event",
			expect.anything()
		);
	});

	it("records a database processing failure for retry", async () => {
		rpc
			.mockResolvedValueOnce({ data: null, error: null })
			.mockResolvedValueOnce({ data: null, error: { code: "failure" } });
		await expect(
			processStripeCheckoutEvent(event("checkout.session.completed"))
		).rejects.toThrow();
		expect(rpc).toHaveBeenLastCalledWith("record_stripe_event_failure", {
			p_event_id: "evt_test_123",
		});
	});

	it("records provider timeouts without completing an event", async () => {
		retrieveSession.mockRejectedValue(new Error("timeout"));
		await expect(
			processStripeCheckoutEvent(event("checkout.session.completed"))
		).rejects.toThrow();
		expect(rpc).toHaveBeenLastCalledWith("record_stripe_event_failure", {
			p_event_id: "evt_test_123",
		});
	});
});
