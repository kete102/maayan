import { z } from "zod";

export const orderNotificationSnapshotSchema = z
	.object({
		orderId: z.uuid(),
		customerEmail: z.email(),
		customerName: z.string().trim().min(1).max(201),
		phone: z.string().trim().min(1).max(30),
		address: z.object({
			line1: z.string().trim().min(1).max(200),
			line2: z.string().max(200).nullable(),
			city: z.string().trim().min(1).max(100),
			province: z.string().trim().min(1).max(100),
			postalCode: z.string().trim().min(1).max(10),
			country: z.literal("ES"),
		}),
		items: z
			.array(
				z.object({
					name: z.string().trim().min(1).max(200),
					quantity: z.number().int().min(1).max(2),
					unitPriceCents: z.number().int().positive(),
				})
			)
			.min(1),
		subtotalCents: z.number().int().positive(),
		discountCents: z.number().int().nonnegative(),
		shippingCents: z.number().int().nonnegative(),
		totalCents: z.number().int().positive(),
		currency: z.literal("eur"),
		// Absent in snapshots queued before dedications existed.
		dedication: z.string().trim().min(1).max(300).nullish(),
	})
	.refine(
		(order) =>
			order.items.reduce(
				(sum, item) => sum + item.unitPriceCents * item.quantity,
				0
			) === order.subtotalCents &&
			order.subtotalCents - order.discountCents + order.shippingCents ===
				order.totalCents &&
			order.discountCents <= order.subtotalCents
	);

export const orderNotificationPayloadSchema = z.object({
	from: z.string().min(1).max(300),
	to: z.email(),
	subject: z.string().min(1).max(300),
	html: z.string().min(1),
	replyTo: z.email(),
});

export type OrderNotificationSnapshot = z.infer<
	typeof orderNotificationSnapshotSchema
>;
export type OrderNotificationPayload = z.infer<
	typeof orderNotificationPayloadSchema
>;
export type OrderNotificationKind =
	"customer_confirmation" | "internal_notification";
