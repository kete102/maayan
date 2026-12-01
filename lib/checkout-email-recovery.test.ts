import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	createRecoveryToken,
	recoveryBrowserHash,
	recoveryEmailHash,
	recoveryEmailSchema,
	recoveryRecipientHash,
	recoveryTokenHash,
} from "@/lib/checkout-email-recovery";

beforeEach(() => vi.stubEnv("CHECKOUT_RECOVERY_SECRET", "a".repeat(64)));

describe("email recovery credentials", () => {
	it("normalizes the domain without changing the mailbox local part", () => {
		expect(recoveryEmailSchema.parse("Ana@EXAMPLE.COM")).toBe(
			"Ana@example.com"
		);
		expect(recoveryRecipientHash("Ana@example.com")).not.toBe(
			recoveryRecipientHash("ana@example.com")
		);
		expect(recoveryEmailHash("Ana@example.com")).toBe(
			recoveryEmailHash("ana@example.com")
		);
	});
	it("creates independent high-entropy links and keeps only their hashes", () => {
		const first = createRecoveryToken();
		const second = createRecoveryToken();
		expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
		expect(first).not.toBe(second);
		expect(recoveryTokenHash(first)).toMatch(/^[a-f0-9]{64}$/);
		expect(() => recoveryTokenHash("not-a-token")).toThrow();
	});
	it("binds access to the browser and rejects missing recovery secrets", () => {
		expect(recoveryBrowserHash("a".repeat(64))).not.toBe(
			recoveryBrowserHash("b".repeat(64))
		);
		vi.stubEnv("CHECKOUT_RECOVERY_SECRET", "short");
		expect(() => recoveryEmailHash("ana@example.com")).toThrow();
	});
});
