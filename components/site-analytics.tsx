"use client";

import { Analytics, type BeforeSendEvent } from "@vercel/analytics/next";
import { usePathname } from "next/navigation";

export function sanitizeAnalyticsEvent(
	event: BeforeSendEvent
): BeforeSendEvent | null {
	try {
		const isRelative = event.url.startsWith("/") && !event.url.startsWith("//");
		const url = isRelative
			? new URL(event.url, "https://example.invalid")
			: new URL(event.url);
		if (url.protocol !== "https:" && url.protocol !== "http:") return null;
		if (url.pathname.replace(/\/+$/, "") === "/checkout/recover") return null;
		url.search = "";
		url.hash = "";
		return { ...event, url: isRelative ? url.pathname : url.toString() };
	} catch {
		return null;
	}
}

export function SiteAnalytics() {
	const pathname = usePathname();
	if (pathname?.replace(/\/+$/, "") === "/checkout/recover") return null;
	return <Analytics beforeSend={sanitizeAnalyticsEvent} />;
}
