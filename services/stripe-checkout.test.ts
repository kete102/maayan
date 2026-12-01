import { afterEach, describe, expect, it, vi } from "vitest";
import type { CheckoutOrder } from "@/schemas/checkout";

const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("@/lib/stripe", () => ({
	getStripe: () => ({ checkout: { sessions: { create } } }),
}));

import { createStripeCheckoutSession } from "@/services/stripe-checkout";

afterEach(() => vi.unstubAllEnvs());

describe("hosted Stripe checkout", () => {
	it.each([0, 500])(
		"uses card only and the server order totals with discount %i",
		async (discount) => {
			vi.stubEnv("APP_URL", "http://localhost:3000");
			vi.stubEnv("STRIPE_WAITLIST_COUPON_ID", "coupon_test");
			const order: CheckoutOrder = {
				order_id: "00000000-0000-4000-8000-000000000001",
				product_id: "00000000-0000-4000-8000-000000000002",
				product_name: "Test Bible",
				quantity: 2,
				unit_price_cents: 3300,
				subtotal_cents: 6600,
				discount_cents: discount,
				shipping_cents: 472,
				total_cents: 7072 - discount,
				currency: "eur",
				reservation_id: "00000000-0000-4000-8000-000000000003",
				expires_at: "2027-01-01T10:31:00Z",
				stripe_checkout_session_id: null,
				stripe_session_expires_at: "2027-01-01T10:31:00Z",
				reused: false,
				customer_email: "customer@example.com",
			};
			create.mockResolvedValue({
				id: "cs_test_123",
				url: "https://checkout.stripe.test/session",
				amount_total: order.total_cents,
				currency: "eur",
				expires_at: 1798799460,
			});

			await createStripeCheckoutSession({ order });

			expect(create).toHaveBeenCalledOnce();
			const [params, options] = create.mock.calls[0];
			expect(params).toMatchObject({
				mode: "payment",
				ui_mode: "hosted_page",
				allowed_payment_method_types: ["card"],
				allow_promotion_codes: false,
				customer_email: "customer@example.com",
				payment_intent_data: { receipt_email: "customer@example.com" },
				line_items: [
					{ price_data: { currency: "eur", unit_amount: 3300 }, quantity: 2 },
				],
				shipping_options: [
					{
						shipping_rate_data: {
							fixed_amount: { amount: 472, currency: "eur" },
						},
					},
				],
			});
			expect(params.discounts).toEqual(
				discount ? [{ coupon: "coupon_test" }] : undefined
			);
			expect(options.idempotencyKey).toBe(`checkout:${order.order_id}`);
		}
	);
});
