import { z } from "zod";
import { checkRateLimit } from "@/lib/check-rate-limit";
import { recoveryEmailSchema } from "@/lib/checkout-email-recovery";
import { sendCheckoutRecoveryEmail } from "@/services/checkout-email-recovery";

export const runtime = "nodejs";

export async function POST(request: Request) {
	const headers = { "Cache-Control": "no-store" };
	const appUrl = process.env.APP_URL;
	if (!appUrl)
		return Response.json(
			{ error: "Servicio no disponible." },
			{ status: 503, headers }
		);
	if (request.headers.get("origin") !== new URL(appUrl).origin)
		return Response.json(
			{ error: "Petición no permitida." },
			{ status: 403, headers }
		);
	const limited = await checkRateLimit(request, "checkout");
	if (limited) return limited;
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return Response.json(
			{ error: "Petición no válida." },
			{ status: 400, headers }
		);
	}
	const parsed = z
		.object({ email: recoveryEmailSchema })
		.strict()
		.safeParse(body);
	if (!parsed.success)
		return Response.json(
			{ error: "Introduce un correo electrónico válido." },
			{ status: 400, headers }
		);
	if (
		process.env.CHECKOUT_RECOVERY_EMAIL_ENABLED !== "true" ||
		!process.env.RESEND_API_KEY ||
		!process.env.MAAYAN_EMAIL_FROM ||
		!/^[a-f0-9]{64}$/.test(process.env.CHECKOUT_RECOVERY_SECRET ?? "")
	) {
		return Response.json(
			{ error: "No se puede solicitar la recuperación ahora." },
			{ status: 503, headers }
		);
	}
	try {
		await sendCheckoutRecoveryEmail(parsed.data.email);
	} catch {
		// A recipient-specific provider or database error must not reveal whether
		// an address exists. Log no email, tokens, links, or provider details.
		console.error("Checkout recovery email request failed");
	}
	return Response.json({ ok: true }, { status: 202, headers });
}
