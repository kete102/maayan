import "server-only";

import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { getCheckoutCookiesConfig } from "@/config/checkout-cookies";

export async function getCheckoutBrowserSecret(): Promise<string | null> {
	const cookieStore = await cookies();
	const checkoutCookieConfig = getCheckoutCookiesConfig();

	const value = cookieStore.get(checkoutCookieConfig.name)?.value;

	if (!value || !/^[a-f0-9]{64}$/.test(value)) {
		return null;
	}

	return value;
}

export async function initializeCheckoutBrowserSecret(): Promise<void> {
	const existingSecret = await getCheckoutBrowserSecret();

	if (existingSecret) return;

	const checkoutCookieConfig = getCheckoutCookiesConfig();

	if (existingSecret) {
		return;
	}

	const cookieStore = await cookies();
	const secret = randomBytes(32).toString("hex");

	cookieStore.set(checkoutCookieConfig.name, secret, {
		maxAge: checkoutCookieConfig.maxAge,
		path: checkoutCookieConfig.path,
		httpOnly: checkoutCookieConfig.httpOnly,
		sameSite: checkoutCookieConfig.sameSite,
		secure: checkoutCookieConfig.secure,
	});
}
