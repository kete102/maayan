import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@/services/checkout-recovery-cleanup", () => ({
	cleanupCheckoutRecovery: vi.fn(),
}));
import { GET } from "@/app/api/cron/cleanup-checkout-recovery/route";
import { cleanupCheckoutRecovery } from "@/services/checkout-recovery-cleanup";

function request(authorization?: string) {
	return new Request("https://maayan.shop/api/cron/cleanup-checkout-recovery", {
		headers: authorization ? { authorization } : {},
	});
}
afterEach(() => vi.unstubAllEnvs());

describe("checkout recovery cleanup endpoint", () => {
	it("rejects missing configuration and invalid credentials without running cleanup", async () => {
		vi.stubEnv("CRON_SECRET", "");
		expect((await GET(request())).status).toBe(401);
		vi.stubEnv("CRON_SECRET", "secret");
		expect((await GET(request("Bearer incorrect"))).status).toBe(401);
		expect((await GET(request("Bearer secret-extra"))).status).toBe(401);
		expect(cleanupCheckoutRecovery).not.toHaveBeenCalled();
	});
	it("returns only aggregate results and disables caching", async () => {
		vi.stubEnv("CRON_SECRET", "secret");
		vi.mocked(cleanupCheckoutRecovery).mockResolvedValueOnce({
			links: 1,
			grants: 2,
			rateLimits: 3,
		});
		const response = await GET(request("Bearer secret"));
		expect(response.status).toBe(200);
		expect(response.headers.get("Cache-Control")).toBe("no-store");
		expect(await response.json()).toEqual({
			links: 1,
			grants: 2,
			rateLimits: 3,
		});
	});
	it("returns a safe error when cleanup fails", async () => {
		vi.stubEnv("CRON_SECRET", "secret");
		vi.mocked(cleanupCheckoutRecovery).mockRejectedValueOnce(
			new Error("sensitive detail")
		);
		const response = await GET(request("Bearer secret"));
		expect(response.status).toBe(503);
		expect(JSON.stringify(await response.json())).not.toContain(
			"sensitive detail"
		);
	});
});
