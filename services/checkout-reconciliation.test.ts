import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
import { reconcileCheckoutOrders } from "@/services/checkout-reconciliation";

const orderId = "00000000-0000-4000-8000-000000000001";
const sessionId = "cs_test_123";
const session = {
	id: sessionId,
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
	metadata: { order_id: orderId },
	livemode: false,
	status: "succeeded",
	amount: 3772,
	amount_received: 3772,
	currency: "eur",
};

beforeEach(() => {
	vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_local");
	rpc.mockReset().mockImplementation((name: string) => {
		if (name === "claim_checkout_reconciliation")
			return Promise.resolve({
				data: [{ order_id: orderId, session_id: sessionId }],
				error: null,
			});
		if (name === "apply_verified_stripe_checkout")
			return Promise.resolve({ data: "paid", error: null });
		return Promise.resolve({ data: true, error: null });
	});
	retrieveSession.mockReset().mockResolvedValue(session);
	retrieveIntent.mockReset().mockResolvedValue(intent);
});
afterEach(() => vi.unstubAllEnvs());

describe("checkout reconciliation", () => {
	it("applies a verified payment and finishes its claim", async () => {
		const result = await reconcileCheckoutOrders();
		expect(result.claimed).toBe(1);
		expect(result.counts.resolved).toBe(1);
		expect(rpc).toHaveBeenCalledWith(
			"apply_verified_stripe_checkout",
			expect.objectContaining({
				p_order_id: orderId,
				p_session_id: sessionId,
				p_action: "paid",
				p_payment_intent_id: "pi_test_123",
				p_amount_total: 3772,
			})
		);
		expect(rpc).toHaveBeenCalledWith(
			"finish_checkout_reconciliation",
			expect.objectContaining({ p_order_id: orderId, p_outcome: "resolved" })
		);
	});

	it("never releases a missing session ID", async () => {
		rpc.mockImplementation((name: string) =>
			name === "claim_checkout_reconciliation"
				? Promise.resolve({
						data: [{ order_id: orderId, session_id: null }],
						error: null,
					})
				: Promise.resolve({ data: true, error: null })
		);
		const result = await reconcileCheckoutOrders();
		expect(result.counts.missing_session).toBe(1);
		expect(retrieveSession).not.toHaveBeenCalled();
		expect(rpc).not.toHaveBeenCalledWith(
			"apply_verified_stripe_checkout",
			expect.anything()
		);
	});

	it("releases only an expired unpaid session verified by Stripe", async () => {
		retrieveSession.mockResolvedValue({
			...session,
			status: "expired",
			payment_status: "unpaid",
			payment_intent: null,
		});
		rpc.mockImplementation((name: string) =>
			name === "claim_checkout_reconciliation"
				? Promise.resolve({
						data: [{ order_id: orderId, session_id: sessionId }],
						error: null,
					})
				: Promise.resolve({
						data:
							name === "apply_verified_stripe_checkout" ? "cancelled" : true,
						error: null,
					})
		);
		const result = await reconcileCheckoutOrders();
		expect(result.counts.resolved).toBe(1);
		expect(rpc).toHaveBeenCalledWith(
			"apply_verified_stripe_checkout",
			expect.objectContaining({ p_action: "expired" })
		);
	});

	it.each([
		[
			"open",
			{ ...session, status: "open", payment_status: "unpaid" },
			"session_open",
		],
		["unpaid", { ...session, payment_status: "unpaid" }, "payment_unconfirmed"],
	])(
		"does not transition a session that is %s",
		async (_label, current, expected) => {
			retrieveSession.mockResolvedValue(current);
			await reconcileCheckoutOrders();
			expect(rpc).not.toHaveBeenCalledWith(
				"apply_verified_stripe_checkout",
				expect.anything()
			);
			expect(rpc).toHaveBeenCalledWith(
				"finish_checkout_reconciliation",
				expect.objectContaining({ p_outcome: expected })
			);
		}
	);

	it("does not release an expired session whose payment is still processing", async () => {
		retrieveSession.mockResolvedValue({
			...session,
			status: "expired",
			payment_status: "unpaid",
		});
		retrieveIntent.mockResolvedValue({ ...intent, status: "processing" });
		const result = await reconcileCheckoutOrders();
		expect(result.counts.payment_unconfirmed).toBe(1);
		expect(rpc).not.toHaveBeenCalledWith(
			"apply_verified_stripe_checkout",
			expect.anything()
		);
	});

	it.each([
		["incorrect order", { ...session, metadata: { order_id: "other" } }],
		["incorrect session", { ...session, id: "cs_other" }],
		["incorrect environment", { ...session, livemode: true }],
		["incorrect currency", { ...session, currency: "usd" }],
	])("preserves reservations for %s", async (_label, current) => {
		retrieveSession.mockResolvedValue(current);
		const result = await reconcileCheckoutOrders();
		expect(result.counts.inconsistent).toBe(1);
		expect(rpc).not.toHaveBeenCalledWith(
			"apply_verified_stripe_checkout",
			expect.anything()
		);
	});

	it("records a temporary Stripe failure and keeps the order pending", async () => {
		retrieveSession.mockRejectedValue(new Error("timeout"));
		const result = await reconcileCheckoutOrders();
		expect(result.counts.provider_error).toBe(1);
		expect(rpc).not.toHaveBeenCalledWith(
			"apply_verified_stripe_checkout",
			expect.anything()
		);
	});

	it.each([
		["P0001", "inconsistent"],
		["connection_error", "provider_error"],
	])(
		"records a database transition failure (%s) without releasing reservations",
		async (code, outcome) => {
			rpc.mockImplementation((name: string) => {
				if (name === "claim_checkout_reconciliation")
					return Promise.resolve({
						data: [{ order_id: orderId, session_id: sessionId }],
						error: null,
					});
				if (name === "apply_verified_stripe_checkout")
					return Promise.resolve({ data: null, error: { code } });
				return Promise.resolve({ data: true, error: null });
			});
			await reconcileCheckoutOrders();
			expect(rpc).toHaveBeenCalledWith(
				"finish_checkout_reconciliation",
				expect.objectContaining({ p_outcome: outcome })
			);
		}
	);

	it("reports an order requiring a refund without refunding it automatically", async () => {
		rpc.mockImplementation((name: string) =>
			name === "claim_checkout_reconciliation"
				? Promise.resolve({
						data: [{ order_id: orderId, session_id: sessionId }],
						error: null,
					})
				: Promise.resolve({
						data:
							name === "apply_verified_stripe_checkout"
								? "pending_refund"
								: true,
						error: null,
					})
		);
		const result = await reconcileCheckoutOrders();
		expect(result.counts.pending_refund).toBe(1);
	});

	it("reports a lost reconciliation lease", async () => {
		rpc.mockImplementation((name: string) =>
			name === "claim_checkout_reconciliation"
				? Promise.resolve({
						data: [{ order_id: orderId, session_id: sessionId }],
						error: null,
					})
				: Promise.resolve({
						data: name === "apply_verified_stripe_checkout" ? "paid" : false,
						error: null,
					})
		);
		const result = await reconcileCheckoutOrders();
		expect(result.claimFailures).toBe(1);
	});

	it("refuses an unidentifiable Stripe environment before claiming orders", async () => {
		vi.stubEnv("STRIPE_SECRET_KEY", "unknown");
		await expect(reconcileCheckoutOrders()).rejects.toThrow();
		expect(rpc).not.toHaveBeenCalled();
	});
});
