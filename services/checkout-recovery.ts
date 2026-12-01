import "server-only";

import { generateOrderAccessToken } from "@/lib/order-access-token";
import { getStripe } from "@/lib/stripe";
import { getSupabase } from "@/lib/supabase/server";
import { verifyStripeSession } from "@/services/stripe-session-verification";
import { recoveryBrowserHash } from "@/lib/checkout-email-recovery";

export type CheckoutRecovery =
	| { state: "open"; checkoutUrl: string }
	| { state: "paid" }
	| { state: "refunded" }
	| { state: "cancelled" }
	| { state: "needs_review" };

function stripeLivemode(): boolean {
	const key = process.env.STRIPE_SECRET_KEY ?? "";
	if (/^(sk|rk)_test_/.test(key)) return false;
	if (/^(sk|rk)_live_/.test(key)) return true;
	throw new Error("Stripe environment cannot be determined");
}

export async function recoverCheckoutAttempt(
	checkoutAttemptId: string,
	browserSecret: string
): Promise<CheckoutRecovery> {
	const attemptId = checkoutAttemptId.toLowerCase();
	const { hash } = generateOrderAccessToken(attemptId, browserSecret);
	const db = getSupabase();
	const { data: ownedOrder, error } = await db
		.from("orders")
		.select("id,status,stripe_checkout_session_id,total_cents,currency")
		.eq("checkout_attempt_id", attemptId)
		.eq("access_token_hash", hash)
		.maybeSingle();
	if (error) throw new Error("Failed to retrieve checkout attempt");
	let order = ownedOrder;
	if (!order) {
		const grant = await db.rpc("get_checkout_recovery_grant", {
			p_attempt_id: attemptId,
			p_browser_hash: recoveryBrowserHash(browserSecret),
		});
		if (grant.error)
			throw new Error("Failed to retrieve checkout recovery grant");
		order = grant.data?.[0] ?? null;
	}
	// An absent row may be an unauthorized request or a creation still in flight.
	if (!order) return { state: "needs_review" };
	if (order.status === "refunded") return { state: "refunded" };
	if (["paid", "fulfilled"].includes(order.status)) {
		return { state: "paid" };
	}
	if (
		!["pending_payment", "payment_failed", "cancelled"].includes(
			order.status
		) ||
		!order.stripe_checkout_session_id
	)
		return { state: "needs_review" };

	const session = await getStripe().checkout.sessions.retrieve(
		order.stripe_checkout_session_id,
		{},
		{ timeout: 4000, maxNetworkRetries: 0 }
	);
	if (
		session.id !== order.stripe_checkout_session_id ||
		session.amount_total !== order.total_cents ||
		session.currency !== order.currency
	)
		return { state: "needs_review" };
	const verified = await verifyStripeSession(
		session,
		order.id,
		stripeLivemode()
	);
	if (verified.state === "open") {
		if (order.status !== "pending_payment" || !session.url)
			return { state: "needs_review" };
		let url: URL;
		try {
			url = new URL(session.url);
		} catch {
			return { state: "needs_review" };
		}
		if (url.protocol !== "https:" || url.hostname !== "checkout.stripe.com")
			return { state: "needs_review" };
		return { state: "open", checkoutUrl: url.href };
	}
	if (verified.state === "unconfirmed") return { state: "needs_review" };
	const applied = await db.rpc("apply_verified_stripe_checkout", {
		p_order_id: order.id,
		p_session_id: session.id,
		p_amount_total: verified.amount,
		p_currency: verified.currency,
		p_action: verified.state,
		...(verified.paymentIntentId && {
			p_payment_intent_id: verified.paymentIntentId,
		}),
	});
	if (applied.error) throw new Error("Failed to reconcile checkout attempt");
	if (applied.data === "refunded") return { state: "refunded" };
	if (["paid", "fulfilled"].includes(applied.data)) return { state: "paid" };
	if (applied.data === "cancelled" && verified.state === "expired")
		return { state: "cancelled" };
	return { state: "needs_review" };
}
