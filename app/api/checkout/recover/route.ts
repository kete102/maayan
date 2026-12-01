import { z } from "zod";
import { checkRateLimit } from "@/lib/check-rate-limit";
import { getCheckoutBrowserSecret } from "@/lib/checkout-cookie";
import { recoverCheckoutAttempt } from "@/services/checkout-recovery";

export const runtime = "nodejs";

export async function POST(request: Request) {
	const headers = { "Cache-Control": "no-store" };
	const appUrl = process.env.APP_URL;
	if (!appUrl)
		return Response.json(
			{ error: "Servicio no disponible." },
			{ status: 503, headers }
		);
	if (request.headers.get("origin") !== new URL(appUrl).origin) {
		return Response.json(
			{ error: "Petición no permitida." },
			{ status: 403, headers }
		);
	}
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
		.object({ checkoutAttemptId: z.uuid() })
		.strict()
		.safeParse(body);
	if (!parsed.success)
		return Response.json(
			{ error: "Petición no válida." },
			{ status: 400, headers }
		);
	const browserSecret = await getCheckoutBrowserSecret();
	if (!browserSecret)
		return Response.json({ state: "needs_review" }, { headers });
	try {
		return Response.json(
			await recoverCheckoutAttempt(
				parsed.data.checkoutAttemptId,
				browserSecret
			),
			{ headers }
		);
	} catch {
		// Do not leak credentials, order details, or provider responses.
		return Response.json(
			{ error: "No se puede consultar la compra ahora." },
			{ status: 503, headers }
		);
	}
}
