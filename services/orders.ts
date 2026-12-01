import "server-only";

import { hashCheckoutRequest } from "@/lib/checkout-request-hash";
import { generateOrderAccessToken } from "@/lib/order-access-token";
import { checkoutOrderSchema, type CheckoutRequest } from "@/schemas/checkout";
import { getSupabase } from "@/lib/supabase/server";
import { mapSupabaseCheckoutError } from "@/errors/supabase-checkout";

type CreateCheckoutOrderInput = {
	request: CheckoutRequest;
	shippingCents: number;
	browserSecret: string;
};

export async function getCheckoutAttemptShipping({
	checkoutAttemptId,
	browserSecret,
}: {
	checkoutAttemptId: string;
	browserSecret: string;
}): Promise<number | null> {
	const attemptId = checkoutAttemptId.toLowerCase();
	const { hash } = generateOrderAccessToken(attemptId, browserSecret);
	const { data, error } = await getSupabase()
		.from("orders")
		.select("shipping_cents")
		.eq("checkout_attempt_id", attemptId)
		.eq("access_token_hash", hash)
		.maybeSingle();

	if (error)
		throw new Error("Failed to retrieve checkout attempt", { cause: error });
	return data?.shipping_cents ?? null;
}

export async function createCheckoutOrder({
	request,
	shippingCents,
	browserSecret,
}: CreateCheckoutOrderInput) {
	const supabase = getSupabase();

	const attemptId = request.checkoutAttemptId.toLowerCase();

	const { token, hash } = generateOrderAccessToken(attemptId, browserSecret);

	const requestHash = hashCheckoutRequest(request);

	const { data, error } = await supabase.rpc(
		"create_idempotent_checkout_order",
		{
			p_product_id: request.productId,
			p_quantity: request.quantity,
			p_access_token_hash: hash,
			p_shipping_cents: shippingCents,
			p_checkout_attempt_id: attemptId,
			p_checkout_request_hash: requestHash,

			p_customer: {
				firstName: request.customer.firstName,
				lastName: request.customer.lastName,
				email: request.customer.email,
				phone: request.customer.phone,
			},

			p_shipping_address: {
				addressLine1: request.shippingAddress.addressLine1,
				addressLine2: request.shippingAddress.addressLine2 ?? null,
				city: request.shippingAddress.city,
				province: request.shippingAddress.province,
				postalCode: request.postalCode,
				country: request.country,
			},

			...(request.discountCode !== undefined && {
				p_discount_code: request.discountCode,
			}),

			...(request.dedication !== undefined && {
				p_dedication: request.dedication,
			}),
		}
	);

	if (error) {
		throw mapSupabaseCheckoutError(error);
	}

	const order = checkoutOrderSchema.parse(data);

	return {
		order,
		accessToken: token,
	};
}

type AttachCheckoutSessionInput = {
	orderId: string;
	sessionId: string;
	expiresAt: number;
};

export async function attachCheckoutSession({
	orderId,
	sessionId,
	expiresAt,
}: AttachCheckoutSessionInput): Promise<void> {
	const supabase = getSupabase();

	const { error } = await supabase.rpc("attach_checkout_session", {
		p_order_id: orderId,
		p_session_id: sessionId,
		p_expires_at: new Date(expiresAt * 1000).toISOString(),
	});

	if (error) {
		throw new Error("Failed to attach checkout session", { cause: error });
	}
}

export async function releaseCheckoutOrder(orderId: string): Promise<void> {
	const supabase = getSupabase();

	const { data, error } = await supabase.rpc("release_reservation", {
		p_order_id: orderId,
	});

	if (error) {
		throw new Error("Failed to release checkout order", { cause: error });
	}

	if (data !== "cancelled") {
		throw new Error(`Unexpected order status: ${data}`);
	}
}
