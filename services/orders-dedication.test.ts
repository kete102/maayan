import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ getSupabase: () => ({ rpc }) }));
import { createCheckoutOrder } from "@/services/orders";
import { checkoutRequestSchema } from "@/schemas/checkout";

const base = {
	checkoutAttemptId: "00000000-0000-4000-8000-000000000010",
	adultConfirmed: true,
	productId: "00000000-0000-4000-8000-000000000001",
	quantity: 1,
	country: "ES",
	postalCode: "28001",
	customer: {
		firstName: "Ana",
		lastName: "García",
		email: "ana@example.com",
		phone: "600000000",
	},
	shippingAddress: {
		addressLine1: "Calle 1",
		city: "Madrid",
		province: "Madrid",
	},
};

const order = {
	order_id: "00000000-0000-4000-8000-000000000020",
	product_id: base.productId,
	product_name: "Origen",
	quantity: 1,
	unit_price_cents: 3300,
	subtotal_cents: 3300,
	discount_cents: 0,
	shipping_cents: 472,
	total_cents: 3772,
	currency: "eur",
	reservation_id: "00000000-0000-4000-8000-000000000030",
	expires_at: "2026-12-01T10:00:00+00:00",
	stripe_checkout_session_id: null,
	stripe_session_expires_at: "2026-12-01T10:00:00+00:00",
	reused: false,
	customer_email: "ana@example.com",
};

beforeEach(() => {
	vi.stubEnv("CHECKOUT_ACCESS_TOKEN_SECRET", "test-secret");
	vi.stubEnv("CHECKOUT_REQUEST_HASH_SECRET", "test-secret");
	rpc.mockReset();
	rpc.mockResolvedValue({ data: order, error: null });
});
afterEach(() => vi.unstubAllEnvs());

describe("checkout order dedication", () => {
	it("passes the dedication to the order creation function", async () => {
		await createCheckoutOrder({
			request: checkoutRequestSchema.parse({
				...base,
				dedication: "Para Ana",
			}),
			shippingCents: 472,
			browserSecret: "a".repeat(64),
		});
		expect(rpc).toHaveBeenCalledWith(
			"create_idempotent_checkout_order",
			expect.objectContaining({ p_dedication: "Para Ana" })
		);
	});

	it("omits the parameter when there is no dedication", async () => {
		await createCheckoutOrder({
			request: checkoutRequestSchema.parse(base),
			shippingCents: 472,
			browserSecret: "a".repeat(64),
		});
		expect(rpc.mock.calls[0][1]).not.toHaveProperty("p_dedication");
	});
});
