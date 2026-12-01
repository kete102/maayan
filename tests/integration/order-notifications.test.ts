import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("@/lib/email/send-order-notification", () => ({
	sendOrderNotification: send,
}));
import { processOrderNotifications } from "@/services/order-notifications";

const enabled = process.env.RUN_LOCAL_ORDER_EMAIL_INTEGRATION === "1";
const dbUrl = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const productId = randomUUID();
const runId = randomUUID();
const sessionId = `local_fixture_${randomUUID()}`;
const email = `email-fixture-${runId}@example.com`;
const discount = `EMAIL-TEST-${runId}`;
let orderId = "";
let started = false;

function db(sql: string) {
	return execFileSync(
		"psql",
		[dbUrl, "-XAtq", "-v", "ON_ERROR_STOP=1", "-c", sql],
		{ encoding: "utf8" }
	).trim();
}

describe.skipIf(!enabled)("order notifications with local PostgreSQL", () => {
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
		// The worker claims a general batch; never consume existing user jobs.
		if (
			db(
				"SELECT count(*) FROM public.order_notification_outbox WHERE status = 'pending' AND next_attempt_at <= now() AND (claim_until IS NULL OR claim_until <= now());"
			) !== "0"
		) {
			throw new Error(
				"Existing notification jobs are eligible; use an isolated database"
			);
		}
		vi.stubEnv("MAAYAN_EMAIL_FROM", "MAAYAN <info@maayan.shop>");
		vi.stubEnv("ORDER_NOTIFICATION_EMAIL", "orders@example.com");
		vi.stubEnv("RESEND_API_KEY", "re_test_fake_never_sent");
		started = true;
		db(`INSERT INTO public.products (id, slug, name, short_description, description, price_cents, stock, active)
			VALUES ('${productId}', 'email-integration-${runId}', 'Test Bible', 'Test', 'Test', 3300, 3, true);
			INSERT INTO public.waitlist (user_email,user_name,user_last_name,privacy_accepted_at,discount_code,discount_code_expires_at)
			VALUES ('${email}', 'Test', 'Customer', now(), '${discount}', now() + interval '1 day');`);
		const hash = randomUUID().replaceAll("-", "").repeat(2);
		orderId =
			db(`SELECT public.create_idempotent_checkout_order('${productId}'::uuid, 2, '${hash}', 472, '${randomUUID()}'::uuid, repeat('b', 64),
			'{"firstName":"Test","lastName":"Customer","email":"customer@example.com","phone":"+34600000000"}'::jsonb,
			'{"addressLine1":"Test 1","city":"Madrid","province":"Madrid","postalCode":"28001","country":"ES"}'::jsonb,
			'${discount}')->>'order_id';`);
		if (!/^[0-9a-f-]{36}$/.test(orderId))
			throw new Error("Could not create fixture order");
		db(`UPDATE public.orders SET stripe_checkout_session_id = '${sessionId}' WHERE id = '${orderId}'::uuid;
			SELECT public.apply_verified_stripe_checkout('${orderId}'::uuid, '${sessionId}', 6572, 'eur', 'paid', 'pi_local_fixture_${runId}');`);
	});

	afterAll(() => {
		vi.unstubAllEnvs();
		if (!started) return;
		if (
			!orderId ||
			db(
				`SELECT count(*) FROM public.order_items WHERE product_id = '${productId}'::uuid;`
			) !== "1"
		) {
			throw new Error(
				`Unexpected fixture state; preserve product ${productId} for investigation`
			);
		}
		db(`BEGIN; DELETE FROM public.waitlist WHERE user_email = '${email}' AND discount_code = '${discount}';
			DELETE FROM public.orders WHERE id = '${orderId}'::uuid AND stripe_checkout_session_id = '${sessionId}';
			DELETE FROM public.products WHERE id = '${productId}'::uuid; COMMIT;`);
	});

	it("keeps a confirmed payment while retrying the same customer email payload", async () => {
		let customerAttempts = 0;
		send.mockImplementation(
			(_key: string, _id: string, payload: { to: string }) => {
				if (payload.to === "customer@example.com" && customerAttempts++ === 0)
					return Promise.resolve({ outcome: "retry" });
				return Promise.resolve({
					outcome: "sent",
					providerId: `provider-fixture-${payload.to === "customer@example.com" ? "customer" : "internal"}`,
				});
			}
		);

		const first = await processOrderNotifications();
		expect(first.claimed).toBe(2);
		expect(first.sent).toBe(1);
		expect(first.retry).toBe(1);
		expect(
			db(
				`SELECT status || '|' || (confirmation_email_sent_at IS NULL) FROM public.orders WHERE id = '${orderId}'::uuid;`
			)
		).toBe("paid|true");
		expect(
			db(
				`SELECT count(*) FROM public.order_notification_outbox WHERE order_id = '${orderId}'::uuid AND status = 'pending' AND first_send_at IS NOT NULL AND payload IS NOT NULL;`
			)
		).toBe("1");
		db(
			`UPDATE public.order_notification_outbox SET next_attempt_at = now() - interval '1 second' WHERE order_id = '${orderId}'::uuid AND status = 'pending';`
		);
		const second = await processOrderNotifications();
		expect(second.sent).toBe(1);
		expect(
			db(
				`SELECT count(*) FROM public.order_notification_outbox WHERE order_id = '${orderId}'::uuid AND status = 'sent' AND snapshot IS NULL AND payload IS NULL;`
			)
		).toBe("2");
		expect(
			db(
				`SELECT confirmation_email_sent_at IS NOT NULL FROM public.orders WHERE id = '${orderId}'::uuid;`
			)
		).toBe("t");
		const customerCalls = send.mock.calls.filter(
			(call) => call[2].to === "customer@example.com"
		);
		expect(customerCalls).toHaveLength(2);
		expect(customerCalls[0][1]).toBe(customerCalls[1][1]);
		expect(customerCalls[0][2]).toEqual(customerCalls[1][2]);
		expect(customerCalls[0][2].html).toContain("65,72");
	});
});
