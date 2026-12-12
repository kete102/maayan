import { timingSafeEqual } from "node:crypto";
import { getCronEnv } from "@/config/env/server";
import { NextResponse } from "next/server";
import { reconcileCheckoutOrders } from "@/services/checkout-reconciliation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function authorized(request: Request): boolean {
	const { cronSecret: secret } = getCronEnv();
	const authorization = request.headers.get("authorization") ?? "";
	if (!secret) return false;
	const expected = Buffer.from(`Bearer ${secret}`);
	const actual = Buffer.from(authorization);
	return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export async function GET(request: Request) {
	const headers = { "Cache-Control": "no-store" };
	if (!authorized(request))
		return NextResponse.json(
			{ error: "Unauthorized" },
			{ status: 401, headers }
		);
	try {
		const result = await reconcileCheckoutOrders();
		return NextResponse.json(result, {
			status: result.claimFailures ? 503 : 200,
			headers,
		});
	} catch {
		console.error("Checkout reconciliation failed");
		return NextResponse.json(
			{ error: "Reconciliation unavailable" },
			{ status: 503, headers }
		);
	}
}
