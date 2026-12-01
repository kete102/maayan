"use client";

import { useEffect } from "react";
import {
	CHECKOUT_ATTEMPT_STORAGE_KEY,
	withCheckoutLock,
} from "@/lib/checkout-client";

// Stripe only redirects here after a completed payment, so the saved attempt
// is no longer needed and must not block the next purchase.
export function ClearCheckoutAttempt() {
	useEffect(() => {
		void withCheckoutLock(async () => {
			localStorage.removeItem(CHECKOUT_ATTEMPT_STORAGE_KEY);
			sessionStorage.removeItem(CHECKOUT_ATTEMPT_STORAGE_KEY);
		}).catch(() => undefined);
	}, []);
	return null;
}
