import "server-only";

import { getRedis } from "@/lib/redis";
import { Ratelimit } from "@upstash/ratelimit";

const isProduction = process.env.VERCEL_ENV === "production";
const environment = isProduction ? "production" : "preview";

export const waitlistRateLimit = new Ratelimit({
	redis: getRedis(),
	limiter: Ratelimit.slidingWindow(isProduction ? 5 : 100, "1 h"),
	prefix: isProduction
		? "maayan:waitlist:production"
		: "maayan:waitlist:preview",
	analytics: false,
});

export const shippingRateLimit = new Ratelimit({
	redis: getRedis(),
	limiter: Ratelimit.slidingWindow(isProduction ? 20 : 100, "1 m"),
	prefix: `maayan:shipping:${environment}`,
	analytics: false,
});

export const checkoutRateLimit = new Ratelimit({
	redis: getRedis(),
	limiter: Ratelimit.slidingWindow(isProduction ? 5 : 100, "1 m"),
	prefix: `maayan:checkout:${environment}`,
	analytics: false,
});
