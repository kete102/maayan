import { z } from "zod";

export const customerSchema = z
	.object({
		firstName: z.string().trim().min(1, "Introduce tu nombre.").max(100),

		lastName: z.string().trim().min(1, "Introduce tus apellidos.").max(100),

		email: z
			.email({
				message: "Introduce un correo electrónico válido.",
			})
			.trim()
			.max(254),

		phone: z
			.string()
			.trim()
			.transform((value) => value.replace(/[\s()-]/g, ""))
			.pipe(
				z.string().regex(/^\+?[1-9]\d{7,14}$/, "Introduce un teléfono válido.")
			),
	})
	.strict();

export type Customer = z.infer<typeof customerSchema>;
