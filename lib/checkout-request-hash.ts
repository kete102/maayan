import "server-only";

import { createHmac } from "node:crypto";
import type { CheckoutRequest } from "@/schemas/checkout";

export function hashCheckoutRequest(input: CheckoutRequest): string {
	const secret = process.env.CHECKOUT_REQUEST_HASH_SECRET;

	if (!secret) {
		throw new Error("Missing CHECKOUT_REQUEST_HASH_SECRET");
	}
	const payload = {
		version: 3,

		productId: input.productId.toLowerCase(),
		quantity: input.quantity,
		country: input.country,
		postalCode: input.postalCode.trim(),
		discountCode: input.discountCode?.trim() || null,
		dedication: input.dedication ?? null,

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

	return createHmac("sha256", secret)
		.update(JSON.stringify(payload))
		.digest("hex");
}
