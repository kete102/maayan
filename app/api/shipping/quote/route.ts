import { NextResponse } from "next/server";

import { shippingQuoteRequestSchema } from "@/schemas/shipping";
import { getShippingQuote } from "@/services/shipping";

import { checkRateLimit } from "@/lib/check-rate-limit";

export const runtime = "nodejs";

export async function POST(request: Request) {
	const rateLimitResponse = await checkRateLimit(request, "shipping");

	if (rateLimitResponse) return rateLimitResponse;

	let body: unknown;

	try {
		body = await request.json();
	} catch {
		return NextResponse.json(
			{ error: "Invalid request body" },
			{ status: 400 }
		);
	}

	const result = shippingQuoteRequestSchema.safeParse(body);

	if (!result.success) {
		return NextResponse.json(
			{
				code: "INVALID_SHIPPING_DETAILS",
				error:
					result.error.issues[0]?.message ??
					"Los datos de envío no son válidos.",
			},
			{ status: 400 }
		);
	}

	try {
		const quote = await getShippingQuote(result.data);

		return NextResponse.json(quote, {
			status: 200,
			headers: {
				"Cache-Control": "no-store",
			},
		});
	} catch (error) {
		console.error("[shipping/quote]", error);

		return NextResponse.json(
			{ error: "Unable to calculate shipping costs" },
			{ status: 502 }
		);
	}
}
