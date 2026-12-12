import { getUpstashRedisApiEnv, getUpstasRedisUrl } from "@/config/env/server";
import { Redis } from "@upstash/redis";
import "server-only";

let redis: Redis | undefined;

export function getRedis() {
	if (!redis) {
		redis = new Redis({
			url: getUpstasRedisUrl().upstashRedisUrl,
			token: getUpstashRedisApiEnv().upstashRedisToken,
		});
	}

	return redis;
}
