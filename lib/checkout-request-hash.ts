import "server-only";

import { createHmac } from "node:crypto";
import { getCheckoutRequestEnv } from "@/config/env/server";
import type { CheckoutRequest } from "@/schemas/checkout";

export function hashCheckoutRequest(input: CheckoutRequest): string {
	const { checkoutRequestHashSecret } = getCheckoutRequestEnv();

	// Requests without a dedication must keep the exact version-2 payload, so
	// an order created before dedications existed can still be resumed.
	const payload = {
		version: input.dedication === undefined ? 2 : 3,

		productId: input.productId.toLowerCase(),
		quantity: input.quantity,
		country: input.country,
		postalCode: input.postalCode.trim(),
		discountCode: input.discountCode?.trim() || null,
		...(input.dedication !== undefined && { dedication: input.dedication }),

		customer: {
			firstName: input.customer.firstName,
			lastName: input.customer.lastName,
			email: input.customer.email,
			phone: input.customer.phone,
		},

		shippingAddress: {
			addressLine1: input.shippingAddress.addressLine1,
			addressLine2: input.shippingAddress.addressLine2 || null,
			city: input.shippingAddress.city,
			province: input.shippingAddress.province,
		},
	};

	return createHmac("sha256", checkoutRequestHashSecret)
		.update(JSON.stringify(payload))
		.digest("hex");
}
