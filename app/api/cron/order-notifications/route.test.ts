import { afterEach, describe, expect, it, vi } from "vitest";
const { process } = vi.hoisted(() => ({ process: vi.fn() }));
vi.mock("@/services/order-notifications", () => ({
	processOrderNotifications: process,
}));
import { GET } from "@/app/api/cron/order-notifications/route";

afterEach(() => vi.unstubAllEnvs());
const request = (authorization = "") =>
	new Request("https://example.test/api/cron/order-notifications", {
		headers: { authorization },
	});

describe("notification worker endpoint", () => {
	it("rejects an absent or incorrect secret", async () => {
		vi.stubEnv("CRON_SECRET", undefined);
		expect((await GET(request("Bearer test"))).status).toBe(401);
		vi.stubEnv("CRON_SECRET", "test-secret");
		const response = await GET(request("Bearer wrong"));
		expect(response.status).toBe(401);
		expect(response.headers.get("Cache-Control")).toBe("no-store");
		expect(process).not.toHaveBeenCalled();
	});

	it("returns aggregate results for an authorized request", async () => {
		vi.stubEnv("CRON_SECRET", "test-secret");
		process.mockResolvedValueOnce({
			claimed: 1,
			sent: 1,
			retry: 0,
			needsReview: 0,
			claimFailures: 0,
		});
		expect((await GET(request("Bearer test-secret"))).status).toBe(200);
	});

	it("returns a safe error when processing fails", async () => {
		vi.stubEnv("CRON_SECRET", "test-secret");
		process.mockRejectedValueOnce(new Error("private data"));
		const response = await GET(request("Bearer test-secret"));
		expect(response.status).toBe(503);
		expect(await response.text()).not.toContain("private data");
	});
});
