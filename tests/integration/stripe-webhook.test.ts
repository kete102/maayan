import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import Stripe from "stripe";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const { retrieveSession, retrieveIntent } = vi.hoisted(() => ({
	retrieveSession: vi.fn(),
	retrieveIntent: vi.fn(),
}));

vi.mock("@/lib/stripe", async () => {
	const { default: StripeClient } = await import("stripe");
	const stripe = new StripeClient("sk_test_signature_only");
	return {
		getStripe: () => ({
			webhooks: stripe.webhooks,
			checkout: { sessions: { retrieve: retrieveSession } },
			paymentIntents: { retrieve: retrieveIntent },
		}),
	};
});

import { POST } from "@/app/api/webhook/stripe/route";

const enabled = process.env.RUN_LOCAL_WEBHOOK_INTEGRATION === "1";
const dbUrl = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const runId = randomUUID();
const productId = randomUUID();
const paidSessionId = `cs_local_fixture_${randomUUID()}`;
const expiredSessionId = `cs_local_fixture_${randomUUID()}`;
const paidIntentId = `pi_local_fixture_${randomUUID()}`;
const paidEventId = `evt_local_fixture_${randomUUID()}`;
const expiredEventId = `evt_local_fixture_${randomUUID()}`;
const webhookSecret = "whsec_local_integration_test";
const stripe = new Stripe("sk_test_signature_only");
let paidOrderId = "";
let expiredOrderId = "";
let fixturesStarted = false;

function db(sql: string) {
	return execFileSync(
		"psql",
		[dbUrl, "-XAtq", "-v", "ON_ERROR_STOP=1", "-c", sql],
		{ encoding: "utf8" }
	).trim();
}

function createOrder(quantity: number, sessionId: string): string {
	const attemptId = randomUUID();
	const accessHash = randomUUID().replaceAll("-", "").repeat(2);
	const id = db(`SELECT public.create_idempotent_checkout_order(
		'${productId}'::uuid, ${quantity}, '${accessHash}', 472, '${attemptId}'::uuid, repeat('b', 64),
		'{"firstName":"Test","lastName":"Customer","email":"test@example.com","phone":"+34600000000"}'::jsonb,
		'{"addressLine1":"Test 1","city":"Madrid","province":"Madrid","postalCode":"28001","country":"ES"}'::jsonb
	)->>'order_id';`);
	if (!/^[0-9a-f-]{36}$/.test(id))
		throw new Error("Fixture order could not be created");
	db(
		`UPDATE public.orders SET stripe_checkout_session_id = '${sessionId}' WHERE id = '${id}'::uuid;`
	);
	return id;
}

function signedRequest(eventId: string, type: string, session: object) {
	const body = JSON.stringify({
		id: eventId,
		type,
		livemode: false,
		data: { object: session },
	});
	const signature = stripe.webhooks.generateTestHeaderString({
		payload: body,
		secret: webhookSecret,
	});
	return new Request("http://localhost:3000/api/webhook/stripe", {
		method: "POST",
		headers: { "stripe-signature": signature },
		body,
	});
}

describe.skipIf(!enabled)("signed webhook with local PostgreSQL", () => {
	beforeAll(() => {
		if (
			!/^http:\/\/(localhost|127\.0\.0\.1):54321\/?$/.test(
				process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""
			) ||
			!/^sk_test_/.test(process.env.STRIPE_SECRET_KEY ?? "")
		)
			throw new Error(
				"Local Supabase and Stripe test credentials are required"
			);
		vi.stubEnv("STRIPE_WEBHOOK_SECRET", webhookSecret);
		fixturesStarted = true;
		db(`INSERT INTO public.products (id, slug, name, short_description, description, price_cents, stock, active)
			VALUES ('${productId}', 'webhook-integration-${runId}', 'Test Bible', 'Test', 'Test', 3300, 3, true);`);
		paidOrderId = createOrder(2, paidSessionId);
		expiredOrderId = createOrder(1, expiredSessionId);
	});

	afterAll(() => {
		vi.unstubAllEnvs();
		if (!fixturesStarted) return;
		const actual = db(
			`SELECT count(*) FROM public.order_items WHERE product_id = '${productId}'::uuid;`
		);
		if (actual !== "2" || !paidOrderId || !expiredOrderId) {
			throw new Error(
				`Unexpected fixture state; preserve product ${productId} for investigation`
			);
		}
		db(`BEGIN;
			DELETE FROM public.stripe_events WHERE id IN ('${paidEventId}', '${expiredEventId}');
			DELETE FROM public.orders WHERE (id = '${paidOrderId}'::uuid AND stripe_checkout_session_id = '${paidSessionId}')
				OR (id = '${expiredOrderId}'::uuid AND stripe_checkout_session_id = '${expiredSessionId}');
			DELETE FROM public.products WHERE id = '${productId}'::uuid;
			COMMIT;`);
	});

	it("retries a transient failure, then consumes a paid order exactly once", async () => {
		const session = {
			id: paidSessionId,
			metadata: { order_id: paidOrderId },
			client_reference_id: paidOrderId,
			mode: "payment",
			livemode: false,
			amount_total: 7072,
			currency: "eur",
			status: "complete",
			payment_status: "paid",
			payment_intent: paidIntentId,
		};
		retrieveSession
			.mockRejectedValueOnce(new Error("temporary failure"))
			.mockResolvedValue(session);
		retrieveIntent.mockResolvedValue({
			id: paidIntentId,
			metadata: { order_id: paidOrderId },
			livemode: false,
			status: "succeeded",
			amount: 7072,
			amount_received: 7072,
			currency: "eur",
		});

		expect(
			(
				await POST(
					signedRequest(paidEventId, "checkout.session.completed", session)
				)
			).status
		).toBe(503);
		expect(
			db(
				`SELECT attempts || '|' || (processed_at IS NULL) || '|' || processing_error FROM public.stripe_events WHERE id = '${paidEventId}';`
			)
		).toBe("1|true|processing_failed");
		expect(
			(
				await POST(
					signedRequest(paidEventId, "checkout.session.completed", session)
				)
			).status
		).toBe(200);
		expect(
			(
				await POST(
					signedRequest(paidEventId, "checkout.session.completed", session)
				)
			).status
		).toBe(200);
		expect(
			db(
				`SELECT status || '|' || stripe_payment_intent_id FROM public.orders WHERE id = '${paidOrderId}'::uuid;`
			)
		).toBe(`paid|${paidIntentId}`);
		expect(
			db(`SELECT stock FROM public.products WHERE id = '${productId}'::uuid;`)
		).toBe("1");
		expect(
			db(
				`SELECT attempts || '|' || (processed_at IS NOT NULL) || '|' || (processing_error IS NULL) FROM public.stripe_events WHERE id = '${paidEventId}';`
			)
		).toBe("3|true|true");
	});

	it("releases a verified expired unpaid session", async () => {
		const session = {
			id: expiredSessionId,
			metadata: { order_id: expiredOrderId },
			client_reference_id: expiredOrderId,
			mode: "payment",
			livemode: false,
			amount_total: 3772,
			currency: "eur",
			status: "expired",
			payment_status: "unpaid",
			payment_intent: null,
		};
		retrieveSession.mockResolvedValue(session);
		expect(
			(
				await POST(
					signedRequest(expiredEventId, "checkout.session.expired", session)
				)
			).status
		).toBe(200);
		expect(
			db(
				`SELECT status FROM public.orders WHERE id = '${expiredOrderId}'::uuid;`
			)
		).toBe("cancelled");
		expect(
			db(
				`SELECT status FROM public.stock_reservations WHERE order_id = '${expiredOrderId}'::uuid;`
			)
		).toBe("released");
	});
});
