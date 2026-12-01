import { describe, expect, it } from "vitest";
import {
	checkoutRequestSchema,
	DEDICATION_MAX_LENGTH,
} from "@/schemas/checkout";

const request = {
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

describe("checkout dedication", () => {
	it("is optional", () => {
		const parsed = checkoutRequestSchema.parse(request);
		expect(parsed.dedication).toBeUndefined();
	});

	it("is trimmed and keeps line breaks normalized", () => {
		const parsed = checkoutRequestSchema.parse({
			...request,
			dedication: "  Para Ana,\r\ncon cariño  ",
		});
		expect(parsed.dedication).toBe("Para Ana,\ncon cariño");
	});

	it("rejects blank, over-long and control-character dedications", () => {
		for (const dedication of [
			"   ",
			"x".repeat(DEDICATION_MAX_LENGTH + 1),
			"hola\u0000mundo",
			"hola\tmundo",
		]) {
			expect(
				checkoutRequestSchema.safeParse({ ...request, dedication }).success
			).toBe(false);
		}
	});

	it("accepts the maximum length", () => {
		expect(
			checkoutRequestSchema.safeParse({
				...request,
				dedication: "x".repeat(DEDICATION_MAX_LENGTH),
			}).success
		).toBe(true);
	});
});
