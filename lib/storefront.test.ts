import { afterEach, describe, expect, it, vi } from "vitest";
import { isStorefrontOpen } from "@/lib/storefront";

afterEach(() => vi.unstubAllEnvs());

describe("storefront sales gate", () => {
	it.each(["production", "development"])(
		"opens in %s at the launch time without a checkout environment switch",
		(environment) => {
			vi.stubEnv("NODE_ENV", environment);
			vi.stubEnv("CHECKOUT_ENABLED", "false");
			expect(isStorefrontOpen(new Date("2026-12-01T07:59:59Z"))).toBe(false);
			expect(isStorefrontOpen(new Date("2026-12-01T08:00:00Z"))).toBe(true);
		}
	);
});
