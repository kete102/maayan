import { z } from "zod";
import { CHECKOUT_CONFIG } from "@/consts/checkout";
import { customerSchema } from "@/schemas/customer";
import { shippingAddressSchema } from "@/schemas/address";

import { shippingQuoteRequestSchema } from "@/schemas/shipping";

export const DEDICATION_MAX_LENGTH = CHECKOUT_CONFIG.maxDedicationLength;

const dedicationSchema = z
	.string()
	.transform((value) => value.replace(/\r\n?/g, "\n"))
	.pipe(
		z
			.string()
			.trim()
			.min(1, "Escribe la dedicatoria o desmarca la opción.")
			.max(
				DEDICATION_MAX_LENGTH,
				`La dedicatoria no puede superar los ${DEDICATION_MAX_LENGTH} caracteres.`
			)
			.refine((value) => !/[^\P{Cc}\n]/u.test(value), {
				message: "La dedicatoria contiene caracteres no válidos.",
			})
	);

export const checkoutRequestSchema = shippingQuoteRequestSchema
	.extend({
		checkoutAttemptId: z.uuid(),
		adultConfirmed: z.literal(true, {
			message: "Confirma que eres mayor de 18 años para continuar.",
		}),

		productId: z.uuid({
			message: "El producto no es válido.",
		}),

		discountCode: z.string().trim().min(1).max(100).optional(),

		dedication: dedicationSchema.optional(),

		customer: customerSchema,

		shippingAddress: shippingAddressSchema,
	})
	.strict();

export type CheckoutRequest = z.infer<typeof checkoutRequestSchema>;

export const checkoutOrderSchema = z.object({
	order_id: z.uuid(),
	product_id: z.uuid(),
	product_name: z.string().min(1),
	quantity: z.number().int().min(1).max(CHECKOUT_CONFIG.maxQuantity),
	unit_price_cents: z.number().int().positive(),
	subtotal_cents: z.number().int().positive(),
	discount_cents: z.number().int().nonnegative(),
	shipping_cents: z.number().int().nonnegative(),
	total_cents: z.number().int().positive(),
	currency: z.literal(CHECKOUT_CONFIG.currency),
	reservation_id: z.uuid(),
	expires_at: z.iso.datetime({ offset: true }),
	stripe_checkout_session_id: z.string().min(1).nullable(),
	stripe_session_expires_at: z.iso.datetime({ offset: true }),
	reused: z.boolean(),
	customer_email: z.email(),
});

export type CheckoutOrder = z.infer<typeof checkoutOrderSchema>;
