import "server-only";

import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { CHECKOUT_COOKIE_CONFIG } from "@/consts/checkout";

export async function getCheckoutBrowserSecret(): Promise<string | null> {
	const cookieStore = await cookies();

	const value = cookieStore.get(CHECKOUT_COOKIE_CONFIG.name)?.value;

	if (!value || !/^[a-f0-9]{64}$/.test(value)) {
		return null;
	}

	return value;
}

export async function initializeCheckoutBrowserSecret(): Promise<void> {
	const existingSecret = await getCheckoutBrowserSecret();

	if (existingSecret) {
		return;
	}

	const cookieStore = await cookies();
	const secret = randomBytes(32).toString("hex");

	cookieStore.set(CHECKOUT_COOKIE_CONFIG.name, secret, {
		maxAge: CHECKOUT_COOKIE_CONFIG.maxAge,
		path: CHECKOUT_COOKIE_CONFIG.path,
		httpOnly: CHECKOUT_COOKIE_CONFIG.httpOnly,
		sameSite: CHECKOUT_COOKIE_CONFIG.sameSite,
		secure: CHECKOUT_COOKIE_CONFIG.secure,
	});
}
