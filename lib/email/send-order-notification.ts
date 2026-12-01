import "server-only";

import { Resend } from "resend";
import type { OrderNotificationPayload } from "@/schemas/order-notification";

export type NotificationDelivery =
	| { outcome: "sent"; providerId: string }
	| { outcome: "retry" | "provider_rejected" };

export async function sendOrderNotification(
	apiKey: string,
	notificationId: string,
	payload: OrderNotificationPayload
): Promise<NotificationDelivery> {
	try {
		const result = await new Resend(apiKey).emails.send(payload, {
			idempotencyKey: `order-notification/${notificationId}`,
			signal: AbortSignal.timeout(8000),
		});
		if (result.error) {
			const code = result.error.statusCode;
			if (
				result.error.name === "concurrent_idempotent_requests" ||
				code === 408 ||
				code === 429 ||
				code === null ||
				code >= 500
			)
				return { outcome: "retry" };
			return { outcome: "provider_rejected" };
		}
		if (!result.data?.id) return { outcome: "retry" };
		return { outcome: "sent", providerId: result.data.id };
	} catch {
		// A timeout may happen after provider acceptance. Always retry with the
		// same stored payload and idempotency key, within the safe time window.
		return { outcome: "retry" };
	}
}
