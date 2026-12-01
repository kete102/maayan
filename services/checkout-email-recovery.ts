import "server-only";

import { Resend } from "resend";
import { getSupabase } from "@/lib/supabase/server";
import {
	createRecoveryToken,
	recoveryBrowserHash,
	recoveryEmailHash,
	recoveryRecipientHash,
	recoveryTokenHash,
} from "@/lib/checkout-email-recovery";

export async function sendCheckoutRecoveryEmail(email: string): Promise<void> {
	// Separate opt-in: never send a real email merely because development runs.
	if (process.env.CHECKOUT_RECOVERY_EMAIL_ENABLED !== "true")
		throw new Error("Recovery email disabled");
	const apiKey = process.env.RESEND_API_KEY;
	const from = process.env.MAAYAN_EMAIL_FROM;
	const appUrl = process.env.APP_URL;
	if (!apiKey || !from || !appUrl)
		throw new Error("Recovery email configuration missing");
	const db = getSupabase();
	const claimed = await db.rpc("claim_checkout_recovery_email", {
		p_email_hash: recoveryEmailHash(email),
	});
	if (claimed.error) throw new Error("Recovery request unavailable");
	// Same outward response as a successfully sent email, without sending more.
	if (!claimed.data) return;
	const found = await db.rpc("find_checkout_recovery_orders", {
		p_email: email,
	});
	if (found.error) throw new Error("Recovery request unavailable");
	const links: string[] = [];
	for (const order of found.data ?? []) {
		const token = createRecoveryToken();
		const saved = await db.from("checkout_recovery_links").insert({
			order_id: order.order_id,
			token_hash: recoveryTokenHash(token),
			recipient_hash: recoveryRecipientHash(email),
		});
		if (saved.error) throw new Error("Recovery request unavailable");
		const url = new URL("/checkout/recover", appUrl);
		url.hash = `token=${token}`;
		links.push(
			`Compra del ${new Intl.DateTimeFormat("es-ES", { dateStyle: "medium", timeZone: "Europe/Madrid" }).format(new Date(order.created_at))}:\n${url.href}`
		);
	}
	const text = links.length
		? `Has solicitado recuperar tus compras de M A A Y A N. Se muestran hasta las diez compras más recientes. Cada enlace es de un solo uso y caduca en 20 minutos. No compartas estos enlaces.\n\n${links.join("\n\n")}\n\nSi no has solicitado este mensaje, puedes ignorarlo.`
		: "Has solicitado recuperar tus compras de M A A Y A N. No hemos encontrado compras asociadas a esta dirección. Si no has solicitado este mensaje, puedes ignorarlo.";
	const result = await new Resend(apiKey).emails.send(
		{ from, to: email, subject: "Recupera tu compra · M A A Y A N", text },
		{ signal: AbortSignal.timeout(8000) }
	);
	if (result.error || !result.data?.id)
		throw new Error("Recovery email delivery unavailable");
}

export async function redeemCheckoutRecoveryEmail(
	token: string,
	browserSecret: string
): Promise<string | null> {
	const db = getSupabase();
	const result = await db.rpc("redeem_checkout_recovery_link", {
		p_token_hash: recoveryTokenHash(token),
		p_browser_hash: recoveryBrowserHash(browserSecret),
	});
	if (result.error) throw new Error("Recovery link unavailable");
	return result.data || null;
}
