import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const preload = resolve("tests/mocks/checkout-e2e-preload.mjs");
const testEnv = {
	...process.env,
	MAAYAN_CHECKOUT_E2E: "1",
	STRIPE_SECRET_KEY: "sk_test_fixture",
	NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
	PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
};

describe("isolated checkout E2E provider fixtures", () => {
	it("refuses to start the real Stripe E2E without explicit opt-in, test keys and local Supabase", () => {
		const script = resolve("scripts/test-stripe-checkout-e2e.mjs");
		for (const unsafe of [
			{ RUN_REAL_CHECKOUT_E2E: "0" },
			{ RUN_REAL_CHECKOUT_E2E: "1", STRIPE_SECRET_KEY: "sk_live_fixture" },
			{
				RUN_REAL_CHECKOUT_E2E: "1",
				NEXT_PUBLIC_SUPABASE_URL: "https://example.invalid",
			},
			{
				RUN_REAL_CHECKOUT_E2E: "1",
				PUBLIC_SUPABASE_URL: "https://example.invalid",
			},
		]) {
			const result = spawnSync(process.execPath, [script], {
				env: { ...testEnv, ...unsafe },
				encoding: "utf8",
				timeout: 5000,
			});
			expect(result.status).not.toBe(0);
		}
	});

	it("refuses a live Stripe key or remote Supabase", () => {
		for (const unsafe of [
			{ STRIPE_SECRET_KEY: "sk_live_fixture" },
			{ NEXT_PUBLIC_SUPABASE_URL: "https://example.invalid" },
			{ PUBLIC_SUPABASE_URL: "https://example.invalid" },
		]) {
			const result = spawnSync(
				process.execPath,
				[`--import=${preload}`, "-e", ""],
				{
					env: { ...testEnv, ...unsafe },
					encoding: "utf8",
					timeout: 5000,
				}
			);
			expect(result.status).not.toBe(0);
			expect(result.stderr).toContain("Unsafe checkout E2E configuration");
		}
	});

	it("simulates the exact shipping quote and Redis pipeline without provider access", () => {
		const program = `
			const shipping = await fetch("https://panel.sendcloud.sc/api/v3/shipping-options", { method: "POST", body: JSON.stringify({ parcels: [{}] }) });
			const redis = await fetch("https://mock-upstash.invalid/pipeline", { method: "POST", body: JSON.stringify([["evalsha"], ["evalsha"]]) });
			const a = await shipping.json(); const b = await redis.json();
			if (a.data[0].quotes[0].price.total.value !== "4.54" || b.length !== 2 || b[0].result[0] !== 99) process.exitCode = 1;
		`;
		const result = spawnSync(
			process.execPath,
			[`--import=${preload}`, "--input-type=module", "-e", program],
			{
				env: testEnv,
				encoding: "utf8",
				timeout: 5000,
			}
		);
		expect(result.status, result.stderr).toBe(0);
	});

	it("blocks unexpected Sendcloud routes rather than using the real provider", () => {
		const program = `try { await fetch("https://panel.sendcloud.sc/api/v3/anything-else"); process.exitCode = 1; } catch {}`;
		const result = spawnSync(
			process.execPath,
			[`--import=${preload}`, "--input-type=module", "-e", program],
			{
				env: testEnv,
				encoding: "utf8",
				timeout: 5000,
			}
		);
		expect(result.status, result.stderr).toBe(0);
	});
});
