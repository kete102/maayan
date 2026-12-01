import { afterEach, describe, expect, it, vi } from "vitest";

const { reconcile } = vi.hoisted(() => ({ reconcile: vi.fn() }));
vi.mock("@/services/checkout-reconciliation", () => ({
	reconcileCheckoutOrders: reconcile,
}));
import { GET } from "@/app/api/cron/reconcile-orders/route";

afterEach(() => vi.unstubAllEnvs());
const request = (authorization = "") =>
	new Request("https://example.test/api/cron/reconcile-orders", {
		headers: { authorization },
	});

describe("reconciliation endpoint", () => {
	it.each([undefined, ""])(
		"rejects requests when the secret is not configured",
		async (secret) => {
			vi.stubEnv("CRON_SECRET", secret);
			expect((await GET(request("Bearer test"))).status).toBe(401);
			expect(reconcile).not.toHaveBeenCalled();
		}
	);

	it("rejects an incorrect secret", async () => {
		vi.stubEnv("CRON_SECRET", "test-secret");
		const response = await GET(request("Bearer wrong"));
		expect(response.status).toBe(401);
		expect(response.headers.get("Cache-Control")).toBe("no-store");
		expect(reconcile).not.toHaveBeenCalled();
	});

	it("returns aggregate results for an authorized request", async () => {
		vi.stubEnv("CRON_SECRET", "test-secret");
		reconcile.mockResolvedValueOnce({ claimed: 1, claimFailures: 0 });
		const response = await GET(request("Bearer test-secret"));
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ claimed: 1, claimFailures: 0 });
	});

	it("reports a failed claim or batch as retryable", async () => {
		vi.stubEnv("CRON_SECRET", "test-secret");
		reconcile
			.mockResolvedValueOnce({ claimed: 1, claimFailures: 1 })
			.mockRejectedValueOnce(new Error("private details"));
		expect((await GET(request("Bearer test-secret"))).status).toBe(503);
		const response = await GET(request("Bearer test-secret"));
		expect(response.status).toBe(503);
		expect(await response.text()).not.toContain("private details");
	});
});
