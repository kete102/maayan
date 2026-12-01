import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/check-rate-limit", () => ({ checkRateLimit: vi.fn() }));
vi.mock("@/lib/checkout-cookie", () => ({ getCheckoutBrowserSecret: vi.fn() }));
vi.mock("@/services/checkout-email-recovery", () => ({
	redeemCheckoutRecoveryEmail: vi.fn(),
}));
import { POST } from "@/app/api/checkout/recovery-email/redeem/route";
import { getCheckoutBrowserSecret } from "@/lib/checkout-cookie";
import { redeemCheckoutRecoveryEmail } from "@/services/checkout-email-recovery";

function request(token: string, origin = "https://maayan.shop") {
	return new Request("https://maayan.shop/api/checkout/recovery-email/redeem", {
		method: "POST",
		headers: { origin, "content-type": "application/json" },
		body: JSON.stringify({ token }),
	});
}
beforeEach(() => vi.stubEnv("APP_URL", "https://maayan.shop"));

describe("email recovery link redemption", () => {
	it("rejects requests without origin, token or browser credentials", async () => {
		expect(
			(await POST(request("A".repeat(43), "https://evil.example"))).status
		).toBe(403);
		expect((await POST(request("invalid"))).status).toBe(400);
		vi.mocked(getCheckoutBrowserSecret).mockResolvedValue(null);
		expect((await POST(request("A".repeat(43)))).status).toBe(409);
		expect(redeemCheckoutRecoveryEmail).not.toHaveBeenCalled();
	});
	it("returns only the attempt id after successful redemption", async () => {
		vi.mocked(getCheckoutBrowserSecret).mockResolvedValue("b".repeat(64));
		vi.mocked(redeemCheckoutRecoveryEmail).mockResolvedValueOnce(
			"00000000-0000-4000-8000-000000000001"
		);
		const response = await POST(request("A".repeat(43)));
		expect(await response.json()).toEqual({
			checkoutAttemptId: "00000000-0000-4000-8000-000000000001",
		});
		expect(response.headers.get("Cache-Control")).toBe("no-store");
	});
	it("rejects expired or already used links without granting access", async () => {
		vi.mocked(getCheckoutBrowserSecret).mockResolvedValue("b".repeat(64));
		vi.mocked(redeemCheckoutRecoveryEmail).mockResolvedValueOnce(null);
		expect((await POST(request("A".repeat(43)))).status).toBe(400);
	});
});
