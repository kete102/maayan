import "server-only";

import { getRedis } from "@/lib/redis";
import { Ratelimit } from "@upstash/ratelimit";
import { getAppEnv } from "@/config/env/server";

let waitlistRateLimit: Ratelimit | undefined;
let shippingRateLimit: Ratelimit | undefined;
let checkoutRateLimit: Ratelimit | undefined;

type RateLimitWindow = Parameters<typeof Ratelimit.slidingWindow>[1];

type RatelimitName = "waitlist" | "shipping" | "checkout";

interface RatelimitConfig {
	name: RatelimitName;
	productionLimit: number;
	nonProductionLimit: number;
	window: RateLimitWindow;
}

function createRatelimit(config: RatelimitConfig): Ratelimit {
	const env = getAppEnv().env;
	const redis = getRedis();
	const limit =
		env === "production" ? config.productionLimit : config.nonProductionLimit;

	return new Ratelimit({
		redis,
		limiter: Ratelimit.slidingWindow(limit, config.window),
		prefix: `maayan:${config.name}:${env}`,
		analytics: false,
	});
}

export function getWaitlistRateLimit() {
	if (!waitlistRateLimit) {
		waitlistRateLimit = createRatelimit({
			name: "waitlist",
			productionLimit: 5,
			nonProductionLimit: 100,
			window: "1 h",
		});
	}

	return waitlistRateLimit;
}

export function getShippingRateLimit() {
	if (!shippingRateLimit) {
		shippingRateLimit = createRatelimit({
			name: "shipping",
			productionLimit: 20,
			nonProductionLimit: 100,
			window: "1 m",
		});
	}

	return shippingRateLimit;
}

export function getCheckoutRateLimit() {
	if (!checkoutRateLimit) {
		checkoutRateLimit = createRatelimit({
			name: "checkout",
			productionLimit: 5,
			nonProductionLimit: 100,
			window: "1 m",
		});
	}

	return checkoutRateLimit;
}
