import "server-only";

import { NextResponse } from "next/server";
import { CheckoutError } from "@/errors/checkout";

export function checkoutErrorResponse(error: unknown): NextResponse {
	const checkoutError =
		error instanceof CheckoutError
			? error
			: new CheckoutError("CHECKOUT_FAILED", {
					cause: error,
				});

	return NextResponse.json(
		{
			code: checkoutError.code,
			error: checkoutError.message,
		},
		{
			status: checkoutError.status,
			headers: {
				"Cache-Control": "no-store",
			},
		}
	);
}
