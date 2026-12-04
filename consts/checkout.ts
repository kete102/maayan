import { getAppEnv } from "@/config/env/server";

export const CHECKOUT_CONFIG = {
	currency: "eur",
	maxQuantity: 2,
	maxDedicationLength: 300,
	reservationTtlminutes: 30,
} as const;

export const CHECKOUT_COOKIE_CONFIG = {
	name: "maayan_checkout",
	maxAge: 60 * 60 * 24 * 7,
	path: "/",
	httpOnly: true,
	sameSite: "lax",
	secure: getAppEnv().env === "production",
} as const;
