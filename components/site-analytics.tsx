"use client";

import { Analytics } from "@vercel/analytics/next";
import { usePathname } from "next/navigation";

// Recovery URLs contain bearer credentials in their fragments.
export function SiteAnalytics() {
	const pathname = usePathname();
	if (pathname === "/checkout/recover") return null;
	return <Analytics />;
}
