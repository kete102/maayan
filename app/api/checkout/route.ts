import { NextResponse } from "next/server";
import { getAppUrlEnv } from "@/config/env/server";
import { checkRateLimit } from "@/lib/check-rate-limit";
import { getCheckoutBrowserSecret } from "@/lib/checkout-cookie";
import { checkoutRequestSchema } from "@/schemas/checkout";
import { startCheckout } from "@/services/checkout";
import { CheckoutError } from "@/errors/checkout";
import { checkoutErrorResponse } from "@/lib/checkout-error-response";
import { isStorefrontOpen } from "@/lib/storefront";

export const runtime = "nodejs";

export async function POST(request: Request) {
	let appOrigin: string;
	try {
		appOrigin = new URL(getAppUrlEnv().appUrl).origin;
	} catch {
		return NextResponse.json(
			{
				code: "INTERNAL_ERROR",
				error: "No se ha podido iniciar la compra.",
			},
			{ status: 500 }
		);
	}

	// 1. Validate request origin
	if (request.headers.get("origin") !== appOrigin) {
		return NextResponse.json(
			{
				code: "INVALID_ORIGIN",
				error: "Petición no permitida.",
			},
			{ status: 403 }
		);
	}

	// Do not accept new orders before the launch time. Webhooks and recovery
	// remain available independently of this gate.
	if (!isStorefrontOpen()) {
		return NextResponse.json(
			{
				code: "CHECKOUT_DISABLED",
				error: "La compra no está disponible en este momento.",
			},
			{ status: 503, headers: { "Cache-Control": "no-store" } }
		);
	}

	// 2. Rate limiting
	const rateLimitResponse = await checkRateLimit(request, "checkout");

	if (rateLimitResponse) {
		return rateLimitResponse;
	}

	// 3. Parse request body
	let body: unknown;

	try {
		body = await request.json();
	} catch {
		return NextResponse.json(
			{
				code: "INVALID_JSON",
				error: "La petición no es válida.",
			},
			{ status: 400 }
		);
	}

	// 4. Validate checkout details
	const result = checkoutRequestSchema.safeParse(body);

	if (!result.success) {
		return NextResponse.json(
			{
				code: "INVALID_CHECKOUT_DETAILS",
				error: "Los datos de compra no son válidos.",
				issues: result.error.issues.map((issue) => ({
					path: issue.path.join("."),
					message: issue.message,
					code: issue.code,
				})),
			},
			{ status: 400 }
		);
	}

	// 5. Retrieve browser credentials
	const browserSecret = await getCheckoutBrowserSecret();

	if (!browserSecret) {
		return NextResponse.json(
			{
				code: "CHECKOUT_NOT_INITIALIZED",
				error: "No se ha inicializado la compra.",
			},
			{ status: 409 }
		);
	}

	// 6. Start checkout
	try {
		const checkout = await startCheckout({
			request: result.data,
			browserSecret,
		});

		return NextResponse.json(checkout, {
			status: 200,
			headers: {
				"Cache-Control": "no-store",
			},
		});
	} catch (error) {
		const isUnexpectedError =
			!(error instanceof CheckoutError) || error.status >= 500;

		if (isUnexpectedError) {
			console.error("Checkout failed", {
				attemptId: result.data.checkoutAttemptId,
				code: error instanceof CheckoutError ? error.code : "CHECKOUT_FAILED",
			});
		}

		return checkoutErrorResponse(error);
	}
}
