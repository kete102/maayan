import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { cleanupCheckoutRecovery } from "@/services/checkout-recovery-cleanup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
	const secret = process.env.CRON_SECRET;
	const actual = Buffer.from(request.headers.get("authorization") ?? "");
	const expected = Buffer.from(secret ? `Bearer ${secret}` : "");
	const headers = { "Cache-Control": "no-store" };
	if (
		!secret ||
		actual.length !== expected.length ||
		!timingSafeEqual(actual, expected)
	) {
		return NextResponse.json(
			{ error: "Unauthorized" },
			{ status: 401, headers }
		);
	}
	try {
		return NextResponse.json(await cleanupCheckoutRecovery(), { headers });
	} catch {
		console.error("Checkout recovery cleanup failed");
		return NextResponse.json(
			{ error: "Recovery cleanup unavailable" },
			{ status: 503, headers }
		);
	}
}
