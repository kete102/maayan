import { z } from "zod";
import { checkRateLimit } from "@/lib/check-rate-limit";
import { getCheckoutBrowserSecret } from "@/lib/checkout-cookie";
import { redeemCheckoutRecoveryEmail } from "@/services/checkout-email-recovery";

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
			{ error: "Enlace no válido." },
			{ status: 400, headers }
		);
	}
	const parsed = z
		.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) })
		.strict()
		.safeParse(body);
	if (!parsed.success)
		return Response.json(
			{ error: "Enlace no válido." },
			{ status: 400, headers }
		);
	const browserSecret = await getCheckoutBrowserSecret();
	if (!browserSecret)
		return Response.json(
			{ error: "No se puede verificar este navegador." },
			{ status: 409, headers }
		);
	try {
		const attemptId = await redeemCheckoutRecoveryEmail(
			parsed.data.token,
			browserSecret
		);
		if (!attemptId)
			return Response.json(
				{ error: "El enlace ha caducado o ya se ha utilizado." },
				{ status: 400, headers }
			);
		return Response.json({ checkoutAttemptId: attemptId }, { headers });
	} catch {
		return Response.json(
			{ error: "No se puede recuperar la compra ahora." },
			{ status: 503, headers }
		);
	}
}
