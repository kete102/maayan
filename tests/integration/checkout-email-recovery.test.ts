import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ send: vi.fn(), retrieve: vi.fn() }));
vi.mock("resend", () => ({
	Resend: class {
		emails = { send: mocks.send };
	},
}));
vi.mock("@/lib/stripe", () => ({
	getStripe: () => ({ checkout: { sessions: { retrieve: mocks.retrieve } } }),
}));
import {
	recoveryBrowserHash,
	recoveryEmailHash,
	recoveryTokenHash,
} from "@/lib/checkout-email-recovery";
import { generateOrderAccessToken } from "@/lib/order-access-token";
import {
	redeemCheckoutRecoveryEmail,
	sendCheckoutRecoveryEmail,
} from "@/services/checkout-email-recovery";
import { recoverCheckoutAttempt } from "@/services/checkout-recovery";

const enabled = process.env.RUN_LOCAL_EMAIL_RECOVERY_INTEGRATION === "1";
const dbUrl = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const productId = randomUUID();
const attemptId = randomUUID();
const email = `recovery-${randomUUID()}@example.test`;
const absentEmail = `absent-${randomUUID()}@example.test`;
const sessionId = `cs_local_fixture_${randomUUID()}`;
let orderId = "";
let productCreated = false;
function db(sql: string) {
	return execFileSync(
		"psql",
		[dbUrl, "-XAtq", "-v", "ON_ERROR_STOP=1", "-c", sql],
		{ encoding: "utf8" }
	).trim();
}
function lastToken(): string {
	const text = String(mocks.send.mock.calls.at(-1)?.[0].text);
	const token = text.match(/#token=([A-Za-z0-9_-]{43})/)?.[1];
	if (!token) throw new Error("Missing fixture recovery token");
	return token;
}

describe.skipIf(!enabled)("email recovery with local PostgreSQL", () => {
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
		vi.stubEnv("CHECKOUT_RECOVERY_SECRET", "d".repeat(64));
		vi.stubEnv("CHECKOUT_RECOVERY_EMAIL_ENABLED", "true");
		vi.stubEnv("RESEND_API_KEY", "re_mock_only");
		vi.stubEnv("MAAYAN_EMAIL_FROM", "MAAYAN <info@maayan.shop>");
		vi.stubEnv("APP_URL", "http://localhost:3000");
		mocks.send.mockResolvedValue({ data: { id: "email_mock" }, error: null });
		const { hash } = generateOrderAccessToken(attemptId, "a".repeat(64));
		db(
			`INSERT INTO public.products (id, slug, name, short_description, description, price_cents, stock, active) VALUES ('${productId}', 'email-recovery-${productId}', 'Test Bible', 'Test', 'Test', 3300, 1, true);`
		);
		productCreated = true;
		orderId = db(
			`SELECT public.create_checkout_order('${productId}'::uuid, 1, '${hash}', 472, NULL)->>'order_id';`
		);
		if (!/^[0-9a-f-]{36}$/.test(orderId))
			throw new Error("Could not create fixture order");
		db(
			`UPDATE public.orders SET checkout_attempt_id = '${attemptId}'::uuid, checkout_request_hash = '${"b".repeat(64)}', customer_email = '${email}', stripe_checkout_session_id = '${sessionId}' WHERE id = '${orderId}'::uuid;`
		);
		mocks.retrieve.mockResolvedValue({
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
		});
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
		const hashes = [recoveryEmailHash(email), recoveryEmailHash(absentEmail)]
			.map((hash) => `'${hash}'`)
			.join(",");
		db(
			`BEGIN; ${orderId ? `DELETE FROM public.orders WHERE id = '${orderId}'::uuid;` : ""} DELETE FROM public.products WHERE id = '${productId}'::uuid; DELETE FROM public.checkout_recovery_email_limits WHERE email_hash IN (${hashes}); COMMIT;`
		);
	});
	it("binds one-time links to the order and new browser, expires links and limits email", async () => {
		await sendCheckoutRecoveryEmail(email);
		const token = lastToken();
		expect(await recoverCheckoutAttempt(attemptId, "b".repeat(64))).toEqual({
			state: "needs_review",
		});
		expect(await redeemCheckoutRecoveryEmail(token, "b".repeat(64))).toBe(
			attemptId
		);
		expect(await redeemCheckoutRecoveryEmail(token, "c".repeat(64))).toBeNull();
		expect(await recoverCheckoutAttempt(attemptId, "b".repeat(64))).toEqual({
			state: "open",
			checkoutUrl: "https://checkout.stripe.com/c/pay/test",
		});
		expect(await recoverCheckoutAttempt(attemptId, "c".repeat(64))).toEqual({
			state: "needs_review",
		});
		db(
			`UPDATE public.checkout_recovery_grants SET expires_at = now() - interval '1 second' WHERE order_id = '${orderId}'::uuid AND browser_hash = '${recoveryBrowserHash("b".repeat(64))}';`
		);
		expect(await recoverCheckoutAttempt(attemptId, "b".repeat(64))).toEqual({
			state: "needs_review",
		});

		await sendCheckoutRecoveryEmail(email);
		const oldAddressToken = lastToken();
		db(
			`UPDATE public.orders SET customer_email = '${absentEmail}' WHERE id = '${orderId}'::uuid;`
		);
		expect(
			await redeemCheckoutRecoveryEmail(oldAddressToken, "c".repeat(64))
		).toBeNull();
		db(
			`UPDATE public.orders SET customer_email = '${email}' WHERE id = '${orderId}'::uuid;`
		);
		db(
			`UPDATE public.checkout_recovery_links SET expires_at = now() - interval '1 second' WHERE token_hash = '${recoveryTokenHash(oldAddressToken)}';`
		);
		expect(
			await redeemCheckoutRecoveryEmail(oldAddressToken, "c".repeat(64))
		).toBeNull();

		await sendCheckoutRecoveryEmail(email);
		const concurrentToken = lastToken();
		const simultaneous = await Promise.all([
			redeemCheckoutRecoveryEmail(concurrentToken, "c".repeat(64)),
			redeemCheckoutRecoveryEmail(concurrentToken, "d".repeat(64)),
		]);
		expect(simultaneous.filter((value) => value === attemptId)).toHaveLength(1);
		expect(simultaneous.filter((value) => value === null)).toHaveLength(1);
		await sendCheckoutRecoveryEmail(email);
		expect(mocks.send).toHaveBeenCalledTimes(3);
		await sendCheckoutRecoveryEmail(absentEmail);
		expect(String(mocks.send.mock.calls.at(-1)?.[0].text)).not.toContain(
			"#token="
		);
		await Promise.all(
			Array.from({ length: 5 }, () => sendCheckoutRecoveryEmail(absentEmail))
		);
		expect(mocks.send).toHaveBeenCalledTimes(6);
		expect(
			db(
				"SELECT has_table_privilege('anon', 'public.checkout_recovery_links', 'select');"
			)
		).toBe("f");
	});
});
