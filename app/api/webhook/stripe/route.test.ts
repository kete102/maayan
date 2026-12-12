import { afterEach, describe, expect, it, vi } from "vitest";

const { constructEvent, getStripe, processEvent } = vi.hoisted(() => ({
	constructEvent: vi.fn(),
	getStripe: vi.fn(),
	processEvent: vi.fn(),
}));

vi.mock("@/lib/stripe", () => ({ getStripe }));
vi.mock("@/services/stripe-webhook", () => ({
	processStripeCheckoutEvent: processEvent,
}));
import { POST } from "@/app/api/webhook/stripe/route";

afterEach(() => vi.unstubAllEnvs());

describe("Stripe webhook fail-safe", () => {
	function request(signature = "test-signature") {
		return new Request("https://example.test/api/webhook/stripe", {
			method: "POST",
			headers: signature ? { "stripe-signature": signature } : {},
			body: '{"raw":"body"}',
		});
	}

	it("rejects requests without a configured webhook secret", async () => {
		vi.stubEnv("STRIPE_WEBHOOK_SECRET", undefined);
		expect((await POST(request())).status).toBe(503);
		expect(getStripe).not.toHaveBeenCalled();
		expect(processEvent).not.toHaveBeenCalled();
	});

	it("rejects requests without a signature", async () => {
		vi.stubEnv("STRIPE_WEBHOOK_SECRET", "test-secret");
		expect((await POST(request(""))).status).toBe(400);
		expect(getStripe).not.toHaveBeenCalled();
	});

	it("rejects an invalid signature without exposing the error", async () => {
		vi.stubEnv("STRIPE_WEBHOOK_SECRET", "test-secret");
		getStripe.mockReturnValueOnce({ webhooks: { constructEvent } });
		constructEvent.mockImplementationOnce(() => {
			throw new Error("sensitive");
		});
		const response = await POST(request());
		expect(response.status).toBe(400);
		expect(await response.text()).toBe("");
		expect(constructEvent).toHaveBeenCalledWith(
			'{"raw":"body"}',
			"test-signature",
			"test-secret"
		);
	});

	it.each(["checkout.session.completed", "checkout.session.expired"])(
		"retries a failed %s event",
		async (type) => {
			vi.stubEnv("STRIPE_WEBHOOK_SECRET", "test-secret");
			getStripe.mockReturnValueOnce({ webhooks: { constructEvent } });
			constructEvent.mockReturnValueOnce({ type });
			processEvent.mockRejectedValueOnce(new Error("test"));
			expect((await POST(request())).status).toBe(503);
		}
	);

	it.each(["checkout.session.completed", "checkout.session.expired"])(
		"acknowledges a processed %s event",
		async (type) => {
			vi.stubEnv("STRIPE_WEBHOOK_SECRET", "test-secret");
			getStripe.mockReturnValueOnce({ webhooks: { constructEvent } });
			constructEvent.mockReturnValueOnce({ type });
			processEvent.mockResolvedValueOnce("paid");
			expect((await POST(request())).status).toBe(200);
			expect(processEvent).toHaveBeenCalledOnce();
		}
	);

	it.each([
		"checkout.session.async_payment_succeeded",
		"checkout.session.async_payment_failed",
	])("does not acknowledge unsupported %s", async (type) => {
		vi.stubEnv("STRIPE_WEBHOOK_SECRET", "test-secret");
		getStripe.mockReturnValueOnce({ webhooks: { constructEvent } });
		constructEvent.mockReturnValueOnce({ type });
		expect((await POST(request())).status).toBe(503);
		expect(processEvent).not.toHaveBeenCalled();
	});

	it("acknowledges an unrelated signed event", async () => {
		vi.stubEnv("STRIPE_WEBHOOK_SECRET", "test-secret");
		getStripe.mockReturnValueOnce({ webhooks: { constructEvent } });
		constructEvent.mockReturnValueOnce({ type: "customer.created" });
		expect((await POST(request())).status).toBe(200);
	});
});
