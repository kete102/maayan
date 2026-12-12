import "server-only";

import { createHash, createHmac } from "node:crypto";
import { getCheckoutAccessTokenEnv } from "@/config/env/server";

export function hashOrderAccessToken(token: string): string {
	return createHash("sha256").update(token).digest("hex");
}

export function generateOrderAccessToken(
	checkoutAttemptId: string,
	browserSecret: string
) {
	const { checkoutAccessTokenSecret } = getCheckoutAccessTokenEnv();

	if (!/^[a-f0-9]{64}$/.test(browserSecret)) {
		throw new Error("Invalid checkout browser secret");
	}

	const payload = JSON.stringify([
		"maayan:order-access:v1",
		checkoutAttemptId.toLowerCase(),
		browserSecret,
	]);

	const token = createHmac("sha256", checkoutAccessTokenSecret)
		.update(payload)
		.digest("base64url");

	return {
		token,
		hash: hashOrderAccessToken(token),
	};
}
