import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const { retrieveSession, retrieveIntent } = vi.hoisted(() => ({
	retrieveSession: vi.fn(),
	retrieveIntent: vi.fn(),
}));
vi.mock("@/lib/stripe", () => ({
	getStripe: () => ({
		checkout: { sessions: { retrieve: retrieveSession } },
		paymentIntents: { retrieve: retrieveIntent },
	}),
}));
import { reconcileCheckoutOrders } from "@/services/checkout-reconciliation";

const enabled = process.env.RUN_LOCAL_RECONCILIATION_INTEGRATION === "1";
const dbUrl = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const productId = randomUUID();
const runId = randomUUID();
const labels = ["paid", "expired", "missing", "open", "timeout"] as const;
type Label = (typeof labels)[number];
const orderIds: Partial<Record<Label, string>> = {};
const sessionIds: Partial<Record<Label, string>> = {};
let fixturesStarted = false;

function db(sql: string) {
	return execFileSync(
		"psql",
		[dbUrl, "-XAtq", "-v", "ON_ERROR_STOP=1", "-c", sql],
		{ encoding: "utf8" }
	).trim();
}

describe.skipIf(!enabled)("reconciliation with local PostgreSQL", () => {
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

		// Only our five fixtures can be at the front of the queue. Never claim
		// unrelated existing test orders from this integration test.
		if (
			db(
				"SELECT count(*) FROM public.orders WHERE status IN ('pending_payment', 'payment_failed') AND reconciliation_after < '1901-01-01'::timestamptz;"
			) !== "0"
		) {
			throw new Error("Unexpected existing reconciliation priority");
		}
		fixturesStarted = true;
		db(`INSERT INTO public.products (id, slug, name, short_description, description, price_cents, stock, active)
			VALUES ('${productId}', 'reconcile-integration-${runId}', 'Test Bible', 'Test', 'Test', 3300, 5, true);`);
		for (const [index, label] of labels.entries()) {
			const hash = randomUUID().replaceAll("-", "").repeat(2);
			const id = db(
				`SELECT public.create_checkout_order('${productId}'::uuid, 1, '${hash}', 472, NULL)->>'order_id';`
			);
			if (!/^[0-9a-f-]{36}$/.test(id))
				throw new Error("Could not create fixture order");
			orderIds[label] = id;
			const sessionId =
				label === "missing" ? null : `cs_local_fixture_${randomUUID()}`;
			if (sessionId) sessionIds[label] = sessionId;
			db(`UPDATE public.orders SET created_at = now() - interval '1 hour',
				reconciliation_after = '1900-01-01'::timestamptz + interval '${index} seconds',
				stripe_checkout_session_id = ${sessionId ? `'${sessionId}'` : "NULL"} WHERE id = '${id}'::uuid;`);
		}
	});

	afterAll(() => {
		if (!fixturesStarted) return;
		if (
			db(
				`SELECT count(*) FROM public.order_items WHERE product_id = '${productId}'::uuid;`
			) !== "5" ||
			labels.some((label) => !orderIds[label])
		) {
			throw new Error(
				`Unexpected fixture state; preserve product ${productId} for investigation`
			);
		}
		const ids = labels.map((label) => `'${orderIds[label]}'::uuid`).join(",");
		db(
			`BEGIN; DELETE FROM public.orders WHERE id IN (${ids}); DELETE FROM public.products WHERE id = '${productId}'::uuid; COMMIT;`
		);
	});

	it("handles final, missing, open and unavailable sessions without touching other orders", async () => {
		const paidIntent = `pi_local_fixture_${runId}`;
		retrieveSession.mockImplementation((id: string) => {
			const label = labels.find((key) => sessionIds[key] === id);
			if (!label || label === "timeout")
				return Promise.reject(new Error("temporary timeout"));
			return Promise.resolve({
				id,
				metadata: { order_id: orderIds[label] },
				client_reference_id: orderIds[label],
				mode: "payment",
				livemode: false,
				amount_total: 3772,
				currency: "eur",
				status:
					label === "paid"
						? "complete"
						: label === "expired"
							? "expired"
							: "open",
				payment_status: label === "paid" ? "paid" : "unpaid",
				payment_intent: label === "paid" ? paidIntent : null,
			});
		});
		retrieveIntent.mockResolvedValue({
			id: paidIntent,
			metadata: { order_id: orderIds.paid },
			livemode: false,
			status: "succeeded",
			amount: 3772,
			amount_received: 3772,
			currency: "eur",
		});

		const result = await reconcileCheckoutOrders();
		expect(result.claimed).toBe(5);
		expect(result.counts).toEqual({
			resolved: 2,
			session_open: 1,
			payment_unconfirmed: 0,
			missing_session: 1,
			provider_error: 1,
			inconsistent: 0,
			pending_refund: 0,
		});
		expect(result.claimFailures).toBe(0);
		expect(
			db(
				`SELECT status FROM public.orders WHERE id = '${orderIds.paid}'::uuid;`
			)
		).toBe("paid");
		expect(
			db(
				`SELECT status FROM public.orders WHERE id = '${orderIds.expired}'::uuid;`
			)
		).toBe("cancelled");
		expect(
			db(
				`SELECT reconciliation_issue FROM public.orders WHERE id = '${orderIds.missing}'::uuid;`
			)
		).toBe("missing_session");
		expect(
			db(
				`SELECT status FROM public.stock_reservations WHERE order_id = '${orderIds.missing}'::uuid;`
			)
		).toBe("active");
		expect(
			db(
				`SELECT status FROM public.stock_reservations WHERE order_id = '${orderIds.timeout}'::uuid;`
			)
		).toBe("active");
		expect(
			db(`SELECT stock FROM public.products WHERE id = '${productId}'::uuid;`)
		).toBe("4");
	});
});
