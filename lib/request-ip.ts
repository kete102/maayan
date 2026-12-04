import "server only";

import { isIP } from "node:net";

export function getRequestIp(request: Request): string | null {
	const ip = request.headers.get("x-real-ip")?.trim();

	if (!ip || isIP(ip) === 0) {
		return null;
	}
	return ip;
}
