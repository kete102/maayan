import { describe, expect, it, vi } from "vitest";
const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ getSupabase: () => ({ rpc }) }));
import { cleanupCheckoutRecovery } from "@/services/checkout-recovery-cleanup";

describe("checkout recovery cleanup", () => {
	it("returns only bounded aggregate counts", async () => {
		rpc.mockResolvedValueOnce({
			data: { links: 2, grants: 3, rateLimits: 4 },
			error: null,
		});
		expect(await cleanupCheckoutRecovery()).toEqual({
			links: 2,
			grants: 3,
			rateLimits: 4,
		});
		expect(rpc).toHaveBeenCalledWith("cleanup_checkout_recovery", {
			p_limit: 100,
		});
	});
	it.each([
		{ data: null, error: { code: "database_error" } },
		{ data: { links: -1, grants: 0, rateLimits: 0 }, error: null },
		{ data: { links: 101, grants: 0, rateLimits: 0 }, error: null },
		{
			data: { links: 1, grants: 0, rateLimits: 0, token: "sensitive" },
			error: null,
		},
	])("rejects failed or unexpected database results", async (response) => {
		rpc.mockResolvedValueOnce(response);
		await expect(cleanupCheckoutRecovery()).rejects.toThrow();
	});
});
