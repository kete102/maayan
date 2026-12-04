import "server-only";

import { createHmac } from "node:crypto";
import { getRequestIp } from "@/lib/request-ip";
import { getAppEnv, getUpstashRedisApiEnv } from "@/config/env/server";

type RateLimitScope = "waitlist" | "shipping" | "checkout";

export async function checkRateLimit(
	request: Request,
	scope: RateLimitScope
): Promise<Response | null> {
	if (getAppEnv().env === "development") {
		return null;
	}

	const unavailableMessage =
		scope === "waitlist"
			? "El registro no está disponible temporalmente."
			: "El servicio no está disponible temporalmente.";

	const ip = getRequestIp(request);

	if (!ip) {
		return Response.json(
			{
				code: "IP_UNAVAILABLE",
				error: unavailableMessage,
			},
			{ status: 503 }
		);
	}

	try {
		const secret = getUpstashRedisApiEnv().upstashRedisRateLimitHashSecret;

		const { getCheckoutRateLimit, getShippingRateLimit, getWaitlistRateLimit } =
			await import("@/lib/rate-limit");

		const limiters = {
			waitlist: getWaitlistRateLimit(),
			shipping: getShippingRateLimit(),
			checkout: getCheckoutRateLimit(),
		};

		const identifier = createHmac("sha256", secret).update(ip).digest("hex");

		const { success, reset } = await limiters[scope].limit(identifier);

		if (!success) {
			return Response.json(
				{
					code: "RATE_LIMITED",
					error: "Has realizado demasiados intentos. Inténtalo más tarde.",
				},
				{
					status: 429,
					headers: {
						"Retry-After": String(
							Math.max(1, Math.ceil((reset - Date.now()) / 1000))
						),
					},
				}
			);
		}

		return null;
	} catch (error) {
		console.error(`[rate-limit:${scope}]`, error);

		return Response.json(
			{
				code: "SERVICE_UNAVAILABLE",
				error: unavailableMessage,
			},
			{ status: 503 }
		);
	}
}
