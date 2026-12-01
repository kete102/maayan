import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { rpc, build, send } = vi.hoisted(() => ({
	rpc: vi.fn(),
	build: vi.fn(),
	send: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ getSupabase: () => ({ rpc }) }));
vi.mock("@/lib/email/order-notification-content", () => ({
	buildOrderNotificationPayload: build,
}));
vi.mock("@/lib/email/send-order-notification", () => ({
	sendOrderNotification: send,
}));
import { processOrderNotifications } from "@/services/order-notifications";

const id = "00000000-0000-4000-8000-000000000001";
const snapshot = {
	orderId: "00000000-0000-4000-8000-000000000002",
	customerEmail: "customer@example.com",
	customerName: "Test Customer",
	phone: "+34600000000",
	address: {
		line1: "Test 1",
		line2: null,
		city: "Madrid",
		province: "Madrid",
		postalCode: "28001",
		country: "ES",
	},
	items: [{ name: "Test Bible", quantity: 1, unitPriceCents: 3300 }],
	subtotalCents: 3300,
	discountCents: 0,
	shippingCents: 472,
	totalCents: 3772,
	currency: "eur",
};
const payload = {
	from: "MAAYAN <info@maayan.shop>",
	to: "customer@example.com",
	subject: "Test",
	html: "<p>Test</p>",
	replyTo: "info@maayan.shop",
};

beforeEach(() => {
	vi.stubEnv("MAAYAN_EMAIL_FROM", "MAAYAN <info@maayan.shop>");
	vi.stubEnv("ORDER_NOTIFICATION_EMAIL", "orders@example.com");
	vi.stubEnv("RESEND_API_KEY", "test-key");
	rpc.mockReset().mockImplementation((name: string) => {
		if (name === "claim_order_notifications")
			return Promise.resolve({
				data: [
					{
						notification_id: id,
						kind: "customer_confirmation",
						snapshot,
						payload: null,
						status: "pending",
					},
				],
				error: null,
			});
		if (
			name === "prepare_order_notification" ||
			name === "start_order_notification_send"
		)
			return Promise.resolve({ data: payload, error: null });
		return Promise.resolve({ data: true, error: null });
	});
	build.mockReset().mockResolvedValue(payload);
	send
		.mockReset()
		.mockResolvedValue({ outcome: "sent", providerId: "email-id" });
});
afterEach(() => vi.unstubAllEnvs());

describe("order notification outbox", () => {
	it("persists payload and attempt before sending, then finishes on provider acceptance", async () => {
		const result = await processOrderNotifications();
		expect(result.sent).toBe(1);
		expect(rpc.mock.calls.map(([name]) => name)).toEqual([
			"claim_order_notifications",
			"prepare_order_notification",
			"start_order_notification_send",
			"finish_order_notification",
		]);
		expect(send).toHaveBeenCalledWith("test-key", id, payload);
		expect(rpc).toHaveBeenLastCalledWith(
			"finish_order_notification",
			expect.objectContaining({
				p_id: id,
				p_outcome: "sent",
				p_provider_id: "email-id",
			})
		);
	});

	it("reuses an existing immutable payload without rerendering", async () => {
		rpc.mockImplementation((name: string) => {
			if (name === "claim_order_notifications")
				return Promise.resolve({
					data: [
						{
							notification_id: id,
							kind: "customer_confirmation",
							snapshot,
							payload,
							status: "pending",
						},
					],
					error: null,
				});
			if (
				name === "prepare_order_notification" ||
				name === "start_order_notification_send"
			)
				return Promise.resolve({ data: payload, error: null });
			return Promise.resolve({ data: true, error: null });
		});
		await processOrderNotifications();
		expect(build).not.toHaveBeenCalled();
		expect(send).toHaveBeenCalledWith("test-key", id, payload);
	});

	it("does not mark a provider attempt when configuration is absent", async () => {
		vi.stubEnv("RESEND_API_KEY", undefined);
		const result = await processOrderNotifications();
		expect(result.retry).toBe(1);
		expect(send).not.toHaveBeenCalled();
		expect(rpc).not.toHaveBeenCalledWith(
			"start_order_notification_send",
			expect.anything()
		);
	});

	it("marks malformed order snapshots for review without sending", async () => {
		rpc.mockImplementation((name: string) =>
			name === "claim_order_notifications"
				? Promise.resolve({
						data: [
							{
								notification_id: id,
								kind: "customer_confirmation",
								snapshot: {},
								payload: null,
								status: "pending",
							},
						],
						error: null,
					})
				: Promise.resolve({ data: true, error: null })
		);
		const result = await processOrderNotifications();
		expect(result.needsReview).toBe(1);
		expect(send).not.toHaveBeenCalled();
		expect(rpc).toHaveBeenLastCalledWith(
			"finish_order_notification",
			expect.objectContaining({ p_outcome: "invalid_data" })
		);
	});

	it.each(["retry", "provider_rejected"] as const)(
		"persists the provider outcome %s",
		async (outcome) => {
			send.mockResolvedValue({ outcome });
			await processOrderNotifications();
			expect(rpc).toHaveBeenLastCalledWith(
				"finish_order_notification",
				expect.objectContaining({ p_outcome: outcome })
			);
		}
	);

	it("does not send an expired idempotency-window job", async () => {
		rpc.mockResolvedValueOnce({
			data: [
				{
					notification_id: id,
					kind: "customer_confirmation",
					snapshot,
					payload,
					status: "needs_review",
				},
			],
			error: null,
		});
		const result = await processOrderNotifications();
		expect(result.needsReview).toBe(1);
		expect(send).not.toHaveBeenCalled();
		expect(rpc).toHaveBeenCalledOnce();
	});

	it("reports a lost lease after provider acceptance without sending twice", async () => {
		rpc.mockImplementation((name: string) => {
			if (name === "claim_order_notifications")
				return Promise.resolve({
					data: [
						{
							notification_id: id,
							kind: "customer_confirmation",
							snapshot,
							payload: null,
							status: "pending",
						},
					],
					error: null,
				});
			if (
				name === "prepare_order_notification" ||
				name === "start_order_notification_send"
			)
				return Promise.resolve({ data: payload, error: null });
			return Promise.resolve({ data: false, error: null });
		});
		const result = await processOrderNotifications();
		expect(result.claimFailures).toBe(1);
		expect(send).toHaveBeenCalledOnce();
	});
});
