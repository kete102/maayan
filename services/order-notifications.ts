import "server-only";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getSupabase } from "@/lib/supabase/server";
import { buildOrderNotificationPayload } from "@/lib/email/order-notification-content";
import { sendOrderNotification } from "@/lib/email/send-order-notification";
import {
	orderNotificationPayloadSchema,
	orderNotificationSnapshotSchema,
} from "@/schemas/order-notification";
import {
	getResendApiEnv,
	getResendEmailFromEnv,
	getResendOrderNotificationEmailEnv,
} from "@/config/env/server";

const claimSchema = z.object({
	notification_id: z.uuid(),
	kind: z.enum(["customer_confirmation", "internal_notification"]),
	snapshot: z.unknown(),
	payload: z.unknown(),
	status: z.enum(["pending", "needs_review"]),
});

type Outcome = "sent" | "retry" | "invalid_data" | "provider_rejected";

export async function processOrderNotifications() {
	const supabase = getSupabase();
	const token = randomUUID();
	const claim = await supabase.rpc("claim_order_notifications", {
		p_token: token,
		p_limit: 5,
	});
	const resendEmailFrom = getResendEmailFromEnv().resendEmailFrom;
	const resendApiKey = getResendApiEnv().resendApiKey;
	const resendOrderNotificationEmail =
		getResendOrderNotificationEmailEnv().resendOrderNotificationEmail;

	if (claim.error || !claim.data)
		throw new Error("Failed to claim order notifications");
	const jobs = z.array(claimSchema).parse(claim.data);
	const result = {
		claimed: jobs.length,
		sent: 0,
		retry: 0,
		needsReview: 0,
		claimFailures: 0,
	};

	for (const job of jobs) {
		if (job.status === "needs_review") {
			result.needsReview++;
			console.error("Order notification requires review", {
				notificationId: job.notification_id,
			});
			continue;
		}

		let outcome: Outcome = "retry";
		let providerId: string | undefined;
		try {
			let payload = job.payload;
			if (payload === null) {
				const snapshot = orderNotificationSnapshotSchema.safeParse(
					job.snapshot
				);
				if (!snapshot.success) {
					outcome = "invalid_data";
				} else if (
					resendEmailFrom &&
					(job.kind !== "internal_notification" || resendOrderNotificationEmail)
				) {
					payload = await buildOrderNotificationPayload(
						job.kind,
						snapshot.data
					);
				}
			}

			const parsed = orderNotificationPayloadSchema.safeParse(payload);
			if (payload !== null && !parsed.success) outcome = "invalid_data";
			if (parsed.success && resendApiKey) {
				const prepared = await supabase.rpc("prepare_order_notification", {
					p_id: job.notification_id,
					p_token: token,
					p_payload: parsed.data,
				});
				if (prepared.error || !prepared.data)
					throw new Error("Could not prepare notification");
				const started = await supabase.rpc("start_order_notification_send", {
					p_id: job.notification_id,
					p_token: token,
				});
				if (started.error || !started.data)
					throw new Error("Could not start notification");
				const stablePayload = orderNotificationPayloadSchema.parse(
					started.data
				);
				const delivery = await sendOrderNotification(
					resendApiKey,
					job.notification_id,
					stablePayload
				);
				outcome = delivery.outcome;
				if (delivery.outcome === "sent") providerId = delivery.providerId;
			}
		} catch {
			// Provider/network/database failures do not change the paid order.
			outcome = "retry";
		}

		const finished = await supabase.rpc("finish_order_notification", {
			p_id: job.notification_id,
			p_token: token,
			p_outcome: outcome,
			...(providerId && { p_provider_id: providerId }),
		});
		if (finished.error || finished.data !== true) {
			result.claimFailures++;
			console.error("Failed to finish order notification", {
				notificationId: job.notification_id,
			});
		} else if (outcome === "sent") {
			result.sent++;
		} else if (outcome === "retry") {
			result.retry++;
		} else {
			result.needsReview++;
			console.error("Order notification requires review", {
				notificationId: job.notification_id,
				outcome,
			});
		}
	}
	return result;
}
