import { NextResponse } from "next/server";
import { getAppUrlEnv } from "@/config/env/server";
import { initializeCheckoutBrowserSecret } from "@/lib/checkout-cookie";

export const runtime = "nodejs";

export async function POST(request: Request) {
	let appOrigin: string;
	try {
		appOrigin = new URL(getAppUrlEnv().appUrl).origin;
	} catch {
		return new Response(null, { status: 500 });
	}

	if (request.headers.get("origin") !== appOrigin) {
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
