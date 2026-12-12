import "server-only";

import { render } from "@react-email/components";
import { OrderConfirmationEmail } from "@/components/emails/order-confirmation";
import {
	orderNotificationPayloadSchema,
	orderNotificationSnapshotSchema,
	type OrderNotificationKind,
	type OrderNotificationPayload,
} from "@/schemas/order-notification";
import {
	getResendEmailFromEnv,
	getResendOrderNotificationEmailEnv,
} from "@/config/env/server";

export async function buildOrderNotificationPayload(
	kind: OrderNotificationKind,
	snapshot: unknown
): Promise<OrderNotificationPayload> {
	const order = orderNotificationSnapshotSchema.parse(snapshot);
	const from = getResendEmailFromEnv().resendEmailFrom;
	const internalRecipient =
		getResendOrderNotificationEmailEnv().resendOrderNotificationEmail;
	const recipient =
		kind === "customer_confirmation" ? order.customerEmail : internalRecipient;
	const html = await render(
		<OrderConfirmationEmail
			order={order}
			kind={kind}
		/>
	);
	return orderNotificationPayloadSchema.parse({
		from,
		to: recipient,
		subject:
			kind === "customer_confirmation"
				? `Confirmación de tu pedido · M A A Y A N · ${order.orderId}`
				: `Nuevo pedido confirmado · M A A Y A N · ${order.orderId}`,
		html,
		replyTo: "info@maayan.shop",
	});
}
