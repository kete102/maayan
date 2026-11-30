import "server-only";

import Stripe from "stripe";

let stripe: Stripe | undefined;

export function getStripe(): Stripe {
	if (!stripe) {
		const secretKey = process.env.STRITE_SECRET_KEY;

		if (!secretKey) {
			throw new Error("Missing STRIPE_SECRET_KEY");
		}

		stripe = new Stripe(secretKey);
	}

	return stripe;
}
