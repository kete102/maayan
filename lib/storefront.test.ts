import { afterEach, describe, expect, it, vi } from "vitest";
import { isStorefrontOpen } from "@/lib/storefront";

afterEach(() => vi.unstubAllEnvs());

describe("storefront sales gate", () => {
	it("stays closed in production until explicitly enabled and the launch time has passed", () => {
		vi.stubEnv("NODE_ENV", "production");
		vi.stubEnv("CHECKOUT_ENABLED", "false");
		expect(isStorefrontOpen(new Date("2026-12-01T10:00:00Z"))).toBe(false);
		vi.stubEnv("CHECKOUT_ENABLED", "true");
		expect(isStorefrontOpen(new Date("2026-12-01T07:59:59Z"))).toBe(false);
		expect(isStorefrontOpen(new Date("2026-12-01T08:00:00Z"))).toBe(true);
	});
	it("allows local development after the launch time without enabling production sales", () => {
		vi.stubEnv("NODE_ENV", "development");
		vi.stubEnv("CHECKOUT_ENABLED", "false");
		expect(isStorefrontOpen(new Date("2026-12-01T08:00:00Z"))).toBe(true);
	});
});
