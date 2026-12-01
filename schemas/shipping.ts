import { z } from "zod";

import { CHECKOUT_CONFIG } from "@/consts/checkout";
import { SHIPPING_CONFIG } from "@/consts/shipping";

const postalCodeSchema = z
	.string()
	.trim()
	.regex(/^(0[1-9]|[1-4]\d|5[0-2])\d{3}$/, {
		message: "El código postal no es válido.",
	})
	.refine(
		(postalCode) =>
			!SHIPPING_CONFIG.excludedPostalCodePrefixes.some((prefix) =>
				postalCode.startsWith(prefix)
			),
		{
			message: "Actualmente solo realizamos envíos a España peninsular.",
		}
	);

export const shippingQuoteRequestSchema = z
	.object({
		country: z.literal(SHIPPING_CONFIG.country),
		postalCode: postalCodeSchema,
		quantity: z.number().int().min(1).max(CHECKOUT_CONFIG.maxQuantity),
	})
	.strict();

export type ShippingQuoteRequest = z.infer<typeof shippingQuoteRequestSchema>;
