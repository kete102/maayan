import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	rpc: vi.fn(),
	from: vi.fn(),
	insert: vi.fn(),
	send: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({
	getSupabase: () => ({ rpc: mocks.rpc, from: mocks.from }),
}));
vi.mock("resend", () => ({
	Resend: class {
		emails = { send: mocks.send };
	},
}));
import {
	sendCheckoutRecoveryEmail,
	redeemCheckoutRecoveryEmail,
} from "@/services/checkout-email-recovery";

beforeEach(() => {
	vi.stubEnv("CHECKOUT_RECOVERY_EMAIL_ENABLED", "true");
	vi.stubEnv("CHECKOUT_RECOVERY_SECRET", "a".repeat(64));
	vi.stubEnv("RESEND_API_KEY", "re_test");
	vi.stubEnv("MAAYAN_EMAIL_FROM", "MAAYAN <info@maayan.shop>");
	vi.stubEnv("APP_URL", "https://maayan.shop");
	mocks.rpc.mockImplementation(async (name: string) =>
		name === "claim_checkout_recovery_email"
			? { data: true, error: null }
			: { data: [], error: null }
	);
	mocks.from.mockReturnValue({ insert: mocks.insert });
	mocks.insert.mockResolvedValue({ error: null });
	mocks.send.mockResolvedValue({ data: { id: "email_test" }, error: null });
});

describe("email recovery requests", () => {
	it("cannot send unless the feature is explicitly enabled", async () => {
		vi.stubEnv("CHECKOUT_RECOVERY_EMAIL_ENABLED", "false");
		await expect(
			sendCheckoutRecoveryEmail("Ana@example.com")
		).rejects.toThrow();
		expect(mocks.send).not.toHaveBeenCalled();
	});
	it("sends a generic message even when no order matches", async () => {
		await sendCheckoutRecoveryEmail("Ana@example.com");
		expect(mocks.send).toHaveBeenCalledOnce();
		expect(mocks.insert).not.toHaveBeenCalled();
	});
	it("sends a link for each order while storing only the token hash", async () => {
		mocks.rpc.mockImplementation(async (name: string) =>
			name === "claim_checkout_recovery_email"
				? { data: true, error: null }
				: {
						data: [{ order_id: "order-1", created_at: "2026-12-01T10:00:00Z" }],
						error: null,
					}
		);
		await sendCheckoutRecoveryEmail("Ana@example.com");
		const payload = mocks.send.mock.calls[0][0];
		const token = String(payload.text).match(/#token=([A-Za-z0-9_-]{43})/)?.[1];
		expect(token).toBeDefined();
		expect(mocks.insert).toHaveBeenCalledWith(
			expect.objectContaining({
				order_id: "order-1",
				token_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
				recipient_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
			})
		);
		expect(JSON.stringify(mocks.insert.mock.calls)).not.toContain(token);
	});
	it("returns normally when the recipient is rate limited", async () => {
		mocks.rpc.mockResolvedValueOnce({ data: false, error: null });
		await expect(
			sendCheckoutRecoveryEmail("Ana@example.com")
		).resolves.toBeUndefined();
		expect(mocks.send).not.toHaveBeenCalled();
	});
	it("redeems only a hash and a browser-bound grant", async () => {
		mocks.rpc.mockResolvedValueOnce({ data: "attempt-id", error: null });
		expect(
			await redeemCheckoutRecoveryEmail("A".repeat(43), "b".repeat(64))
		).toBe("attempt-id");
		expect(mocks.rpc).toHaveBeenCalledWith("redeem_checkout_recovery_link", {
			p_token_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
			p_browser_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
		});
	});
});
