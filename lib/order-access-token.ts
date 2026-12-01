import "server-only";

import { createHash, createHmac } from "node:crypto";

export function hashOrderAccessToken(token: string): string {
	return createHash("sha256").update(token).digest("hex");
}

export function generateOrderAccessToken(
	checkoutAttemptId: string,
	browserSecret: string
) {
	const secret = process.env.CHECKOUT_ACCESS_TOKEN_SECRET;

	if (!secret) {
		throw new Error("Missing CHECKOUT_ACCESS_TOKEN_SECRET");
	}

	if (!/^[a-f0-9]{64}$/.test(browserSecret)) {
		throw new Error("Invalid checkout browser secret");
	}

	const payload = JSON.stringify([
		"maayan:order-access:v1",
		checkoutAttemptId.toLowerCase(),
		browserSecret,
	]);

	const token = createHmac("sha256", secret)
		.update(payload)
		.digest("base64url");

	return {
		token,
		hash: hashOrderAccessToken(token),
	};
}
