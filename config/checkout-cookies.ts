import "server-only";
import { getAppEnv } from "./env/server";

export function getCheckoutCookiesConfig() {
	return {
		name: "maayan_checkout",
		maxAge: 60 * 60 * 24 * 7,
		path: "/",
		httpOnly: true,
		sameSite: "lax",
		secure: getAppEnv().env !== "development",
	} as const;
}
