import "server-only";

import { createHash, createHmac, randomBytes } from "node:crypto";
import { z } from "zod";

export const recoveryEmailSchema = z
	.email()
	.max(254)
	.transform((value) => {
		const at = value.lastIndexOf("@");
		return value.slice(0, at) + "@" + value.slice(at + 1).toLowerCase();
	});

function recoverySecret(): Buffer {
	const value = process.env.CHECKOUT_RECOVERY_SECRET ?? "";
	if (!/^[a-f0-9]{64}$/.test(value))
		throw new Error("Missing or invalid recovery secret");
	return Buffer.from(value, "hex");
}

function scopedHash(scope: string, value: string): string {
	return createHmac("sha256", recoverySecret())
		.update(`${scope}\0${value}`)
		.digest("hex");
}

export function recoveryEmailHash(email: string): string {
	// Case-folding for rate limiting is intentionally stricter than matching.
	return scopedHash("email-rate", email.toLowerCase());
}

export function recoveryRecipientHash(email: string): string {
	return createHash("sha256").update(email).digest("hex");
}

export function recoveryBrowserHash(browserSecret: string): string {
	if (!/^[a-f0-9]{64}$/.test(browserSecret))
		throw new Error("Invalid browser credential");
	return scopedHash("browser-grant", browserSecret);
}

export function createRecoveryToken(): string {
	return randomBytes(32).toString("base64url");
}

export function recoveryTokenHash(token: string): string {
	if (!/^[A-Za-z0-9_-]{43}$/.test(token))
		throw new Error("Invalid recovery token");
	return createHash("sha256").update(token).digest("hex");
}
