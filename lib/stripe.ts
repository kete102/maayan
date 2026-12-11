import "server-only";

import { getStripeApiEnv } from "@/config/env/server";
import Stripe from "stripe";

let stripe: Stripe | undefined;

export function getStripe(): Stripe {
	if (!stripe) {
		stripe = new Stripe(getStripeApiEnv().stripeSecretKey);
	}

	return stripe;
}
