import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const { retrieve } = vi.hoisted(() => ({ retrieve: vi.fn() }));
vi.mock("@/lib/stripe", () => ({
	getStripe: () => ({ checkout: { sessions: { retrieve } } }),
}));
import { generateOrderAccessToken } from "@/lib/order-access-token";
import { recoverCheckoutAttempt } from "@/services/checkout-recovery";

const enabled = process.env.RUN_LOCAL_RECOVERY_INTEGRATION === "1";
const dbUrl = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const productId = randomUUID();
const attemptId = randomUUID();
const sessionId = `cs_local_fixture_${randomUUID()}`;
const browserSecret = "a".repeat(64);
let orderId = "";
let productCreated = false;

function db(sql: string) {
	return execFileSync(
		"psql",
		[dbUrl, "-XAtq", "-v", "ON_ERROR_STOP=1", "-c", sql],
		{ encoding: "utf8" }
	).trim();
}

describe.skipIf(!enabled)("checkout recovery with local PostgreSQL", () => {
	beforeAll(() => {
		vi.stubEnv("CHECKOUT_RECOVERY_SECRET", "b".repeat(64));
		if (
			!/^http:\/\/(localhost|127\.0\.0\.1):54321\/?$/.test(
				process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""
			) ||
			!/^sk_test_/.test(process.env.STRIPE_SECRET_KEY ?? "")
		)
			throw new Error(
				"Local Supabase and Stripe test credentials are required"
			);
		const { hash } = generateOrderAccessToken(attemptId, browserSecret);
		db(
			`INSERT INTO public.products (id, slug, name, short_description, description, price_cents, stock, active) VALUES ('${productId}', 'recovery-${productId}', 'Test Bible', 'Test', 'Test', 3300, 1, true);`
		);
		productCreated = true;
		orderId = db(
			`SELECT public.create_checkout_order('${productId}'::uuid, 1, '${hash}', 472, NULL)->>'order_id';`
		);
		if (!/^[0-9a-f-]{36}$/.test(orderId))
			throw new Error("Could not create fixture order");
		db(
			`UPDATE public.orders SET checkout_attempt_id = '${attemptId}'::uuid, checkout_request_hash = '${"b".repeat(64)}', stripe_checkout_session_id = '${sessionId}' WHERE id = '${orderId}'::uuid;`
		);
	});
	afterAll(() => {
		if (!productCreated) return;
		const count = db(
			`SELECT count(*) FROM public.order_items WHERE product_id = '${productId}'::uuid;`
		);
		if ((orderId && count !== "1") || (!orderId && count !== "0"))
			throw new Error(
				`Unexpected fixture state; preserve product ${productId} for investigation`
			);
		db(
			`BEGIN; ${orderId ? `DELETE FROM public.orders WHERE id = '${orderId}'::uuid;` : ""} DELETE FROM public.products WHERE id = '${productId}'::uuid; COMMIT;`
		);
	});
	it("checks ownership and resolves only an independently verified expired session", async () => {
		const stripeSession = {
			id: sessionId,
			metadata: { order_id: orderId },
			client_reference_id: orderId,
			mode: "payment",
			livemode: false,
			amount_total: 3772,
			currency: "eur",
			status: "open",
			payment_status: "unpaid",
			payment_intent: null,
			url: "https://checkout.stripe.com/c/pay/test",
		};
		retrieve.mockResolvedValue(stripeSession);
		expect(await recoverCheckoutAttempt(attemptId, "b".repeat(64))).toEqual({
			state: "needs_review",
		});
		expect(retrieve).not.toHaveBeenCalled();
		expect(await recoverCheckoutAttempt(attemptId, browserSecret)).toEqual({
			state: "open",
			checkoutUrl: stripeSession.url,
		});
		expect(
			db(
				`SELECT status FROM public.stock_reservations WHERE order_id = '${orderId}'::uuid;`
			)
		).toBe("active");
		retrieve.mockResolvedValue({ ...stripeSession, status: "expired" });
		expect(await recoverCheckoutAttempt(attemptId, browserSecret)).toEqual({
			state: "cancelled",
		});
		expect(
			db(`SELECT status FROM public.orders WHERE id = '${orderId}'::uuid;`)
		).toBe("cancelled");
		expect(
			db(
				`SELECT status FROM public.stock_reservations WHERE order_id = '${orderId}'::uuid;`
			)
		).toBe("released");
	});
});
