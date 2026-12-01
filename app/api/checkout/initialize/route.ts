import { NextResponse } from "next/server";
import { initializeCheckoutBrowserSecret } from "@/lib/checkout-cookie";

export const runtime = "nodejs";

export async function POST(request: Request) {
	const appUrl = process.env.APP_URL;

	if (!appUrl) {
		return new Response(null, { status: 500 });
	}

	if (request.headers.get("origin") !== new URL(appUrl).origin) {
		return new Response(null, { status: 403 });
	}

	await initializeCheckoutBrowserSecret();

	return new NextResponse(null, {
		status: 204,
		headers: {
			"Cache-Control": "no-store",
		},
	});
}
