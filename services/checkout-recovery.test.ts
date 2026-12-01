import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	maybeSingle: vi.fn(),
	eq: vi.fn(),
	select: vi.fn(),
	from: vi.fn(),
	rpc: vi.fn(),
	retrieve: vi.fn(),
	verify: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({
	getSupabase: () => ({ from: mocks.from, rpc: mocks.rpc }),
}));
vi.mock("@/lib/stripe", () => ({
	getStripe: () => ({ checkout: { sessions: { retrieve: mocks.retrieve } } }),
}));
vi.mock("@/lib/order-access-token", () => ({
	generateOrderAccessToken: () => ({ hash: "authorized-hash" }),
}));
vi.mock("@/lib/checkout-email-recovery", () => ({
	recoveryBrowserHash: () => "grant-browser-hash",
}));
vi.mock("@/services/stripe-session-verification", () => ({
	verifyStripeSession: mocks.verify,
}));
import { recoverCheckoutAttempt } from "@/services/checkout-recovery";

const attemptId = "00000000-0000-4000-8000-000000000001";
const order = {
	id: "order-id",
	status: "pending_payment",
	stripe_checkout_session_id: "cs_test_123",
	total_cents: 5000,
	currency: "eur",
};
const session = {
	id: "cs_test_123",
	amount_total: 5000,
	currency: "eur",
	url: "https://checkout.stripe.com/c/pay/test",
};

beforeEach(() => {
	vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_example");
	mocks.from.mockReturnValue({ select: mocks.select });
	mocks.select.mockReturnValue({ eq: mocks.eq });
	mocks.eq.mockReturnValue({ eq: mocks.eq, maybeSingle: mocks.maybeSingle });
	mocks.maybeSingle.mockResolvedValue({ data: order, error: null });
	mocks.retrieve.mockResolvedValue(session);
	mocks.verify.mockResolvedValue({ state: "open" });
	mocks.rpc.mockResolvedValue({ data: "cancelled", error: null });
});

describe("authorized checkout recovery", () => {
	it("requires both the attempt id and browser credential and returns no customer details", async () => {
		expect(await recoverCheckoutAttempt(attemptId, "secret")).toEqual({
			state: "open",
			checkoutUrl: session.url,
		});
		expect(mocks.eq).toHaveBeenCalledWith("checkout_attempt_id", attemptId);
		expect(mocks.eq).toHaveBeenCalledWith(
			"access_token_hash",
			"authorized-hash"
		);
		expect(mocks.verify).toHaveBeenCalledWith(session, order.id, false);
	});
	it("does not reveal whether an unowned attempt exists or assume it is safe to retry", async () => {
		mocks.maybeSingle.mockResolvedValue({ data: null, error: null });
		mocks.rpc.mockResolvedValueOnce({ data: [], error: null });
		expect(await recoverCheckoutAttempt(attemptId, "secret")).toEqual({
			state: "needs_review",
		});
		expect(mocks.retrieve).not.toHaveBeenCalled();
	});
	it("accepts a browser grant created by a verified email link", async () => {
		mocks.maybeSingle.mockResolvedValueOnce({ data: null, error: null });
		mocks.rpc.mockResolvedValueOnce({ data: [order], error: null });
		expect(await recoverCheckoutAttempt(attemptId, "secret")).toEqual({
			state: "open",
			checkoutUrl: session.url,
		});
		expect(mocks.rpc).toHaveBeenCalledWith("get_checkout_recovery_grant", {
			p_attempt_id: attemptId,
			p_browser_hash: "grant-browser-hash",
		});
	});
	it("never releases a missing or unconfirmed session", async () => {
		mocks.maybeSingle.mockResolvedValueOnce({
			data: { ...order, stripe_checkout_session_id: null },
			error: null,
		});
		expect(await recoverCheckoutAttempt(attemptId, "secret")).toEqual({
			state: "needs_review",
		});
		mocks.verify.mockResolvedValueOnce({ state: "unconfirmed" });
		expect(await recoverCheckoutAttempt(attemptId, "secret")).toEqual({
			state: "needs_review",
		});
		expect(mocks.rpc).not.toHaveBeenCalled();
	});
	it("reconciles an expiry only after Stripe verification", async () => {
		mocks.verify.mockResolvedValue({
			state: "expired",
			amount: 5000,
			currency: "eur",
			paymentIntentId: null,
		});
		expect(await recoverCheckoutAttempt(attemptId, "secret")).toEqual({
			state: "cancelled",
		});
		expect(mocks.rpc).toHaveBeenCalledWith(
			"apply_verified_stripe_checkout",
			expect.objectContaining({
				p_order_id: order.id,
				p_session_id: session.id,
				p_action: "expired",
			})
		);
	});
	it("reconciles a verified payment rather than trusting a redirect", async () => {
		mocks.verify.mockResolvedValue({
			state: "paid",
			amount: 5000,
			currency: "eur",
			paymentIntentId: "pi_test",
		});
		mocks.rpc.mockResolvedValue({ data: "paid", error: null });
		expect(await recoverCheckoutAttempt(attemptId, "secret")).toEqual({
			state: "paid",
		});
		expect(mocks.rpc).toHaveBeenCalledWith(
			"apply_verified_stripe_checkout",
			expect.objectContaining({
				p_action: "paid",
				p_payment_intent_id: "pi_test",
			})
		);
	});
	it("does not release attempts requiring a refund or with mismatched amount or URL", async () => {
		mocks.maybeSingle.mockResolvedValueOnce({
			data: { ...order, status: "pending_refund" },
			error: null,
		});
		expect(await recoverCheckoutAttempt(attemptId, "secret")).toEqual({
			state: "needs_review",
		});
		mocks.retrieve.mockResolvedValueOnce({ ...session, amount_total: 1 });
		expect(await recoverCheckoutAttempt(attemptId, "secret")).toEqual({
			state: "needs_review",
		});
		mocks.retrieve.mockResolvedValueOnce({
			...session,
			url: "https://checkout.stripe.com.example.org",
		});
		expect(await recoverCheckoutAttempt(attemptId, "secret")).toEqual({
			state: "needs_review",
		});
		expect(mocks.rpc).not.toHaveBeenCalled();
	});
});
