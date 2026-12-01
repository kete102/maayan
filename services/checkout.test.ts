import { beforeEach, describe, expect, it, vi } from "vitest";
import Stripe from "stripe";
import type { CheckoutRequest } from "@/schemas/checkout";

const { getAttempt, createOrder, attachSession, quote, stripeSession } =
	vi.hoisted(() => ({
		getAttempt: vi.fn(),
		createOrder: vi.fn(),
		attachSession: vi.fn(),
		quote: vi.fn(),
		stripeSession: vi.fn(),
	}));
vi.mock("@/services/orders", () => ({
	getCheckoutAttemptShipping: getAttempt,
	createCheckoutOrder: createOrder,
	attachCheckoutSession: attachSession,
}));
vi.mock("@/services/shipping", () => ({ getShippingQuote: quote }));
vi.mock("@/services/stripe-checkout", () => ({
	getOrCreateStripeCheckoutSession: stripeSession,
}));
import { startCheckout } from "@/services/checkout";

const request: CheckoutRequest = {
	checkoutAttemptId: "00000000-0000-4000-8000-000000000001",
	adultConfirmed: true,
	productId: "00000000-0000-4000-8000-000000000002",
	quantity: 1,
	country: "ES",
	postalCode: "28001",
	customer: {
		firstName: "Test",
		lastName: "Customer",
		email: "test@example.com",
		phone: "+34600000000",
	},
	shippingAddress: {
		addressLine1: "Test 1",
		city: "Madrid",
		province: "Madrid",
	},
};
const browserSecret = "a".repeat(64);

beforeEach(() => {
	getAttempt.mockReset();
	createOrder
		.mockReset()
		.mockResolvedValue({ order: { order_id: "order-id" } });
	attachSession.mockReset().mockResolvedValue(undefined);
	quote.mockReset().mockResolvedValue({ pricing: { totalPriceCents: 472 } });
	stripeSession.mockReset().mockResolvedValue({
		sessionId: "cs_test",
		checkoutUrl: "https://checkout.stripe.test/session",
		expiresAt: 123,
	});
});

describe("checkout retries", () => {
	it("quotes a new checkout before creating the order", async () => {
		getAttempt.mockResolvedValue(null);
		await startCheckout({ request, browserSecret });
		expect(quote).toHaveBeenCalledOnce();
		expect(createOrder).toHaveBeenCalledWith({
			request,
			browserSecret,
			shippingCents: 472,
		});
	});

	it.each([472, 0])(
		"reuses the original shipping amount %i without contacting Sendcloud",
		async (amount) => {
			getAttempt.mockResolvedValue(amount);
			await startCheckout({ request, browserSecret });
			expect(getAttempt).toHaveBeenCalledWith({
				checkoutAttemptId: request.checkoutAttemptId,
				browserSecret,
			});
			expect(quote).not.toHaveBeenCalled();
			expect(createOrder).toHaveBeenCalledWith({
				request,
				browserSecret,
				shippingCents: amount,
			});
		}
	);

	it("does not create a Stripe session when the existing request is rejected", async () => {
		getAttempt.mockResolvedValue(472);
		createOrder.mockRejectedValue(new Error("request mismatch"));
		await expect(startCheckout({ request, browserSecret })).rejects.toThrow();
		expect(stripeSession).not.toHaveBeenCalled();
		expect(attachSession).not.toHaveBeenCalled();
	});

	it("fails closed if the existing-attempt lookup fails", async () => {
		getAttempt.mockRejectedValue(new Error("database unavailable"));
		await expect(startCheckout({ request, browserSecret })).rejects.toThrow();
		expect(quote).not.toHaveBeenCalled();
		expect(createOrder).not.toHaveBeenCalled();
	});

	it.each([
		new Stripe.errors.StripeConnectionError({ message: "Connection failed" }),
		new Stripe.errors.StripeAPIError({ message: "Stripe unavailable" }),
		new Stripe.errors.StripeRateLimitError({ message: "Rate limited" }),
	])("maps temporary Stripe failures to a retryable 503", async (source) => {
		getAttempt.mockResolvedValue(472);
		stripeSession.mockRejectedValue(source);
		await expect(
			startCheckout({ request, browserSecret })
		).rejects.toMatchObject({
			code: "PAYMENT_SERVICE_UNAVAILABLE",
			status: 503,
			cause: source,
		});
		expect(attachSession).not.toHaveBeenCalled();
	});

	it("does not misclassify unexpected Stripe failures as temporary", async () => {
		getAttempt.mockResolvedValue(472);
		stripeSession.mockRejectedValue(new Error("Unexpected"));
		await expect(
			startCheckout({ request, browserSecret })
		).rejects.toMatchObject({
			code: "CHECKOUT_FAILED",
			status: 500,
		});
		expect(attachSession).not.toHaveBeenCalled();
	});
});
