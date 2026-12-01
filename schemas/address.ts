import { z } from "zod";

export const shippingAddressSchema = z
	.object({
		addressLine1: z.string().trim().min(1, "Introduce tu dirección.").max(200),

		addressLine2: z.string().trim().max(200).optional(),

		city: z.string().trim().min(1, "Introduce tu localidad.").max(100),

		province: z.string().trim().min(1, "Introduce tu provincia.").max(100),
	})
	.strict();

export type ShippingAddress = z.infer<typeof shippingAddressSchema>;
