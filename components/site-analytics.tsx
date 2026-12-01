"use client";

import { Analytics, type BeforeSendEvent } from "@vercel/analytics/next";

export function sanitizeAnalyticsEvent(
	event: BeforeSendEvent
): BeforeSendEvent | null {
	try {
		const isRelative = event.url.startsWith("/") && !event.url.startsWith("//");
		const url = isRelative
			? new URL(event.url, "https://example.invalid")
			: new URL(event.url);
		if (url.protocol !== "https:" && url.protocol !== "http:") return null;
		url.search = "";
		url.hash = "";
		return { ...event, url: isRelative ? url.pathname : url.toString() };
	} catch {
		return null;
	}
}

export function SiteAnalytics() {
	return <Analytics beforeSend={sanitizeAnalyticsEvent} />;
}
