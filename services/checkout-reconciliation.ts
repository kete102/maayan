import "server-only";

import { randomUUID } from "node:crypto";
import { getStripe } from "@/lib/stripe";
import { getSupabase } from "@/lib/supabase/server";
import {
	StripeSessionInconsistentError,
	verifyStripeSession,
} from "@/services/stripe-session-verification";

type Outcome =
	| "resolved"
	| "session_open"
	| "payment_unconfirmed"
	| "missing_session"
	| "provider_error"
	| "inconsistent"
	| "pending_refund";

function stripeLivemode(): boolean {
	const key = process.env.STRIPE_SECRET_KEY ?? "";
	if (/^(sk|rk)_test_/.test(key)) return false;
	if (/^(sk|rk)_live_/.test(key)) return true;
	throw new Error("Stripe environment cannot be determined");
}

export async function reconcileCheckoutOrders() {
	const livemode = stripeLivemode();
	const supabase = getSupabase();
	const token = randomUUID();
	const claimed = await supabase.rpc("claim_checkout_reconciliation", {
		p_token: token,
		p_limit: 5,
	});
	if (claimed.error || !claimed.data)
		throw new Error("Failed to claim reconciliation batch");

	const counts: Record<Outcome, number> = {
		resolved: 0,
		session_open: 0,
		payment_unconfirmed: 0,
		missing_session: 0,
		provider_error: 0,
		inconsistent: 0,
		pending_refund: 0,
	};
	let claimFailures = 0;

	for (const order of claimed.data) {
		let outcome: Outcome;
		if (!order.session_id) {
			// A failed attachment or timeout may have hidden a real Stripe session.
			outcome = "missing_session";
		} else {
			try {
				const session = await getStripe().checkout.sessions.retrieve(
					order.session_id,
					{},
					{ timeout: 4000, maxNetworkRetries: 0 }
				);
				if (session.id !== order.session_id)
					throw new StripeSessionInconsistentError("Stripe session mismatch");
				const verified = await verifyStripeSession(
					session,
					order.order_id,
					livemode
				);
				if (verified.state === "open") {
					outcome = "session_open";
				} else if (verified.state === "unconfirmed") {
					outcome = "payment_unconfirmed";
				} else {
					const applied = await supabase.rpc("apply_verified_stripe_checkout", {
						p_order_id: order.order_id,
						p_session_id: session.id,
						p_amount_total: verified.amount,
						p_currency: verified.currency,
						p_action: verified.state,
						...(verified.paymentIntentId && {
							p_payment_intent_id: verified.paymentIntentId,
						}),
					});
					if (applied.error) {
						outcome =
							applied.error.code === "P0001"
								? "inconsistent"
								: "provider_error";
					} else if (applied.data === "pending_refund") {
						outcome = "pending_refund";
					} else if (
						["paid", "cancelled", "fulfilled", "refunded"].includes(
							applied.data
						)
					) {
						outcome = "resolved";
					} else {
						outcome = "inconsistent";
					}
				}
			} catch (error) {
				outcome =
					error instanceof StripeSessionInconsistentError
						? "inconsistent"
						: "provider_error";
			}
		}

		const finish = await supabase.rpc("finish_checkout_reconciliation", {
			p_order_id: order.order_id,
			p_token: token,
			p_outcome: outcome,
		});
		if (finish.error || finish.data !== true) {
			claimFailures++;
			console.error("Failed to finish checkout reconciliation claim", {
				orderId: order.order_id,
			});
		} else {
			counts[outcome]++;
			if (outcome === "pending_refund" || outcome === "inconsistent") {
				console.error("Checkout reconciliation requires review", {
					orderId: order.order_id,
					outcome,
				});
			}
		}
	}

	return { claimed: claimed.data.length, counts, claimFailures };
}
