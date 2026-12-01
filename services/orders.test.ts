import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { from, select, eq, maybeSingle } = vi.hoisted(() => ({
	from: vi.fn(),
	select: vi.fn(),
	eq: vi.fn(),
	maybeSingle: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ getSupabase: () => ({ from }) }));
import { generateOrderAccessToken } from "@/lib/order-access-token";
import { getCheckoutAttemptShipping } from "@/services/orders";

const attemptId = "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA";
const browserSecret = "a".repeat(64);

beforeEach(() => {
	vi.stubEnv("CHECKOUT_ACCESS_TOKEN_SECRET", "test-secret");
	from.mockReturnValue({ select });
	select.mockReturnValue({ eq });
	eq.mockReturnValue({ eq, maybeSingle });
	maybeSingle.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe("checkout attempt shipping lookup", () => {
	it("filters by both attempt id and browser-derived access token hash", async () => {
		maybeSingle.mockResolvedValue({
			data: { shipping_cents: 472 },
			error: null,
		});
		expect(
			await getCheckoutAttemptShipping({
				checkoutAttemptId: attemptId,
				browserSecret,
			})
		).toBe(472);
		expect(from).toHaveBeenCalledWith("orders");
		expect(select).toHaveBeenCalledWith("shipping_cents");
		expect(eq).toHaveBeenNthCalledWith(
			1,
			"checkout_attempt_id",
			attemptId.toLowerCase()
		);
		expect(eq).toHaveBeenNthCalledWith(
			2,
			"access_token_hash",
			generateOrderAccessToken(attemptId, browserSecret).hash
		);
	});

	it("does not treat zero shipping as an absent attempt", async () => {
		maybeSingle.mockResolvedValue({ data: { shipping_cents: 0 }, error: null });
		expect(
			await getCheckoutAttemptShipping({
				checkoutAttemptId: attemptId,
				browserSecret,
			})
		).toBe(0);
	});

	it("returns no data for a different or unknown browser", async () => {
		maybeSingle.mockResolvedValue({ data: null, error: null });
		expect(
			await getCheckoutAttemptShipping({
				checkoutAttemptId: attemptId,
				browserSecret,
			})
		).toBeNull();
	});

	it("fails instead of quoting again when the database lookup fails", async () => {
		maybeSingle.mockResolvedValue({
			data: null,
			error: { message: "database error" },
		});
		await expect(
			getCheckoutAttemptShipping({
				checkoutAttemptId: attemptId,
				browserSecret,
			})
		).rejects.toThrow("Failed to retrieve checkout attempt");
	});
});
