import { beforeEach, describe, expect, it, vi } from "vitest";

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("resend", () => ({
	Resend: class {
		emails = { send };
	},
}));
import { sendOrderNotification } from "@/lib/email/send-order-notification";

const payload = {
	from: "MAAYAN <info@maayan.shop>",
	to: "test@example.com",
	subject: "Test",
	html: "<p>Test</p>",
	replyTo: "info@maayan.shop",
};
beforeEach(() => {
	send.mockReset();
});

describe("Resend order notification delivery", () => {
	it("uses a stable per-notification idempotency key and timeout", async () => {
		send.mockResolvedValue({ data: { id: "email-id" }, error: null });
		expect(
			await sendOrderNotification("test-key", "notification-id", payload)
		).toEqual({ outcome: "sent", providerId: "email-id" });
		expect(send).toHaveBeenCalledWith(payload, {
			idempotencyKey: "order-notification/notification-id",
			signal: expect.any(AbortSignal),
		});
	});

	it.each([
		[{ name: "concurrent_idempotent_requests", statusCode: 409 }, "retry"],
		[
			{ name: "invalid_idempotent_request", statusCode: 409 },
			"provider_rejected",
		],
		[{ name: "validation_error", statusCode: 400 }, "provider_rejected"],
		[{ name: "rate_limit_exceeded", statusCode: 429 }, "retry"],
		[{ name: "internal_server_error", statusCode: 500 }, "retry"],
	])("maps a provider error to %s", async (error, outcome) => {
		send.mockResolvedValue({ data: null, error });
		expect(
			await sendOrderNotification("test-key", "notification-id", payload)
		).toEqual({ outcome });
	});

	it("retries an ambiguous timeout without leaking the provider error", async () => {
		send.mockRejectedValue(new Error("private provider data"));
		expect(
			await sendOrderNotification("test-key", "notification-id", payload)
		).toEqual({ outcome: "retry" });
	});
});
