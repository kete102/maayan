import { isLaunched } from "@/lib/launch";

/** Server-side gate shared by the landing, checkout and waitlist. */
export function isStorefrontOpen(now: Date = new Date()): boolean {
	return isLaunched(now);
}
