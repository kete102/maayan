import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/check-rate-limit", () => ({ checkRateLimit: vi.fn() }));
vi.mock("@/services/checkout-email-recovery", () => ({
	sendCheckoutRecoveryEmail: vi.fn(),
}));
import { POST } from "@/app/api/checkout/recovery-email/route";
import { checkRateLimit } from "@/lib/check-rate-limit";
import { sendCheckoutRecoveryEmail } from "@/services/checkout-email-recovery";

function request(body: string, origin = "https://maayan.shop") {
	return new Request("https://maayan.shop/api/checkout/recovery-email", {
		method: "POST",
		headers: { origin, "content-type": "application/json" },
		body,
	});
}
beforeEach(() => {
	vi.stubEnv("APP_URL", "https://maayan.shop");
	vi.stubEnv("CHECKOUT_RECOVERY_EMAIL_ENABLED", "true");
	vi.stubEnv("CHECKOUT_RECOVERY_SECRET", "a".repeat(64));
	vi.stubEnv("RESEND_API_KEY", "re_mock");
	vi.stubEnv("MAAYAN_EMAIL_FROM", "MAAYAN <info@maayan.shop>");
});

describe("email recovery request endpoint", () => {
	it("rejects invalid origin and invalid input", async () => {
		expect(
			(
				await POST(
					request(
						JSON.stringify({ email: "ana@example.com" }),
						"https://evil.example"
					)
				)
			).status
		).toBe(403);
		expect(
			(await POST(request(JSON.stringify({ email: "invalid" })))).status
		).toBe(400);
		expect(sendCheckoutRecoveryEmail).not.toHaveBeenCalled();
	});
	it("always returns the same generic response for valid requests", async () => {
		const first = await POST(
			request(JSON.stringify({ email: "Known@EXAMPLE.COM" }))
		);
		const second = await POST(
			request(JSON.stringify({ email: "unknown@example.com" }))
		);
		expect(first.status).toBe(202);
		expect(second.status).toBe(202);
		expect(await first.json()).toEqual(await second.json());
		expect(first.headers.get("Cache-Control")).toBe("no-store");
		expect(sendCheckoutRecoveryEmail).toHaveBeenCalledWith("Known@example.com");
	});
	it("rate limits and masks recipient-specific delivery failures", async () => {
		vi.mocked(checkRateLimit).mockResolvedValueOnce(
			new Response(null, { status: 429 })
		);
		expect(
			(await POST(request(JSON.stringify({ email: "ana@example.com" })))).status
		).toBe(429);
		vi.mocked(sendCheckoutRecoveryEmail).mockRejectedValueOnce(
			new Error("no details in response")
		);
		const response = await POST(
			request(JSON.stringify({ email: "ana@example.com" }))
		);
		expect(response.status).toBe(202);
		expect(JSON.stringify(await response.json())).not.toContain(
			"ana@example.com"
		);
	});
	it("reports globally disabled configuration without sending", async () => {
		vi.stubEnv("CHECKOUT_RECOVERY_EMAIL_ENABLED", "false");
		expect(
			(await POST(request(JSON.stringify({ email: "ana@example.com" })))).status
		).toBe(503);
		expect(sendCheckoutRecoveryEmail).not.toHaveBeenCalled();
	});
});
