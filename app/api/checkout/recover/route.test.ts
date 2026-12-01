import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/check-rate-limit", () => ({ checkRateLimit: vi.fn() }));
vi.mock("@/lib/checkout-cookie", () => ({ getCheckoutBrowserSecret: vi.fn() }));
vi.mock("@/services/checkout-recovery", () => ({
	recoverCheckoutAttempt: vi.fn(),
}));
import { POST } from "@/app/api/checkout/recover/route";
import { checkRateLimit } from "@/lib/check-rate-limit";
import { getCheckoutBrowserSecret } from "@/lib/checkout-cookie";
import { recoverCheckoutAttempt } from "@/services/checkout-recovery";

const id = "00000000-0000-4000-8000-000000000001";
function request(body: string, origin = "https://maayan.shop") {
	return new Request("https://maayan.shop/api/checkout/recover", {
		method: "POST",
		headers: { origin, "content-type": "application/json" },
		body,
	});
}
afterEach(() => {
	vi.unstubAllEnvs();
	vi.useRealTimers();
});

describe("checkout recovery endpoint", () => {
	it("rejects a foreign origin and malformed input", async () => {
		vi.stubEnv("APP_URL", "https://maayan.shop");
		expect(
			(
				await POST(
					request(
						JSON.stringify({ checkoutAttemptId: id }),
						"https://evil.example"
					)
				)
			).status
		).toBe(403);
		expect((await POST(request("{"))).status).toBe(400);
		expect(
			(
				await POST(
					request(JSON.stringify({ checkoutAttemptId: id, extra: true }))
				)
			).status
		).toBe(400);
		expect(recoverCheckoutAttempt).not.toHaveBeenCalled();
	});
	it("never exposes order state without the browser cookie", async () => {
		vi.stubEnv("APP_URL", "https://maayan.shop");
		vi.mocked(getCheckoutBrowserSecret).mockResolvedValue(null);
		const response = await POST(
			request(JSON.stringify({ checkoutAttemptId: id }))
		);
		expect(await response.json()).toEqual({ state: "needs_review" });
		expect(response.headers.get("Cache-Control")).toBe("no-store");
		expect(recoverCheckoutAttempt).not.toHaveBeenCalled();
	});
	it("respects rate limits and uses the authorized recovery service", async () => {
		vi.stubEnv("APP_URL", "https://maayan.shop");
		vi.mocked(checkRateLimit).mockResolvedValueOnce(
			new Response(null, { status: 429 })
		);
		expect(
			(await POST(request(JSON.stringify({ checkoutAttemptId: id })))).status
		).toBe(429);
		vi.mocked(getCheckoutBrowserSecret).mockResolvedValue("a".repeat(64));
		vi.mocked(recoverCheckoutAttempt).mockResolvedValue({ state: "paid" });
		const response = await POST(
			request(JSON.stringify({ checkoutAttemptId: id }))
		);
		expect(await response.json()).toEqual({ state: "paid" });
		expect(recoverCheckoutAttempt).toHaveBeenCalledWith(id, "a".repeat(64));
	});

	it("allows recovery before the storefront opens", async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-12-01T07:59:59Z"));
		vi.stubEnv("NODE_ENV", "production");
		vi.stubEnv("APP_URL", "https://maayan.shop");
		vi.mocked(getCheckoutBrowserSecret).mockResolvedValue("a".repeat(64));
		vi.mocked(recoverCheckoutAttempt).mockResolvedValue({ state: "paid" });
		const response = await POST(
			request(JSON.stringify({ checkoutAttemptId: id }))
		);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ state: "paid" });
	});
});
