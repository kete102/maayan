import { afterEach, describe, expect, it, vi } from "vitest";
import { buildOrderNotificationPayload } from "@/lib/email/order-notification-content";

const order = {
	orderId: "00000000-0000-4000-8000-000000000001",
	customerEmail: "customer@example.com",
	customerName: "Ana <script>",
	phone: "+34600000000",
	address: {
		line1: "Calle 1",
		line2: null,
		city: "Madrid",
		province: "Madrid",
		postalCode: "28001",
		country: "ES",
	},
	items: [{ name: "Biblia ORIGEN", quantity: 2, unitPriceCents: 3300 }],
	subtotalCents: 6600,
	discountCents: 500,
	shippingCents: 472,
	totalCents: 6572,
	currency: "eur",
};

afterEach(() => vi.unstubAllEnvs());

describe("order notification content", () => {
	it("renders the customer order, amounts and address with HTML escaping", async () => {
		vi.stubEnv("MAAYAN_EMAIL_FROM", "MAAYAN <info@maayan.shop>");
		const payload = await buildOrderNotificationPayload(
			"customer_confirmation",
			order
		);
		expect(payload.to).toBe("customer@example.com");
		expect(payload.html).toContain("Biblia ORIGEN");
		expect(payload.html).toContain("00000000-0000-4000-8000-000000000001");
		expect(payload.html).toContain("66,00");
		expect(payload.html).toContain("5,00");
		expect(payload.html).toContain("4,72");
		expect(payload.html).toContain("65,72");
		expect(payload.html).toContain("28001");
		expect(payload.html).not.toContain("<script>");
		expect(payload.html).toContain("&lt;script&gt;");
		expect(payload.html).toContain("info@maayan.shop");
	});

	it("uses a separate internal recipient with fulfillment contact details", async () => {
		vi.stubEnv("MAAYAN_EMAIL_FROM", "MAAYAN <info@maayan.shop>");
		vi.stubEnv("ORDER_NOTIFICATION_EMAIL", "orders@example.com");
		const payload = await buildOrderNotificationPayload(
			"internal_notification",
			order
		);
		expect(payload.to).toBe("orders@example.com");
		expect(payload.html).toContain("customer@example.com");
		expect(payload.html).toContain("+34600000000");
		expect(payload.subject).toContain(order.orderId);
	});

	it("shows the handwritten dedication to the team and the customer with HTML escaping", async () => {
		vi.stubEnv("MAAYAN_EMAIL_FROM", "MAAYAN <info@maayan.shop>");
		vi.stubEnv("ORDER_NOTIFICATION_EMAIL", "orders@example.com");
		const withDedication = {
			...order,
			dedication: "Para Ana, con cariño <b>",
		};
		const internal = await buildOrderNotificationPayload(
			"internal_notification",
			withDedication
		);
		expect(internal.html).toContain("Dedicatoria manuscrita");
		expect(internal.html).toContain("Para Ana, con cariño &lt;b&gt;");
		const customer = await buildOrderNotificationPayload(
			"customer_confirmation",
			withDedication
		);
		expect(customer.html).toContain("Tu dedicatoria manuscrita");
	});

	it("omits the dedication section for orders without one", async () => {
		vi.stubEnv("MAAYAN_EMAIL_FROM", "MAAYAN <info@maayan.shop>");
		const payload = await buildOrderNotificationPayload(
			"customer_confirmation",
			{ ...order, dedication: null }
		);
		expect(payload.html).not.toContain("dedicatoria");
	});

	it("renders a single item without a discount", async () => {
		vi.stubEnv("MAAYAN_EMAIL_FROM", "MAAYAN <info@maayan.shop>");
		const single = {
			...order,
			items: [{ ...order.items[0], quantity: 1 }],
			subtotalCents: 3300,
			discountCents: 0,
			totalCents: 3772,
		};
		const payload = await buildOrderNotificationPayload(
			"customer_confirmation",
			single
		);
		expect(payload.html).toContain("33,00");
		expect(payload.html).toContain("37,72");
	});

	it("rejects inconsistent amounts rather than emailing an incorrect receipt", async () => {
		vi.stubEnv("MAAYAN_EMAIL_FROM", "MAAYAN <info@maayan.shop>");
		await expect(
			buildOrderNotificationPayload("customer_confirmation", {
				...order,
				totalCents: 1,
			})
		).rejects.toThrow();
	});
});
