import { timingSafeEqual } from "node:crypto";
import { getCronEnv } from "@/config/env/server";
import { NextResponse } from "next/server";
import { processOrderNotifications } from "@/services/order-notifications";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
	const { cronSecret: secret } = getCronEnv();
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
		const result = await processOrderNotifications();
		return NextResponse.json(result, {
			status: result.claimFailures ? 503 : 200,
			headers,
		});
	} catch {
		console.error("Order notification processing failed");
		return NextResponse.json(
			{ error: "Notification processing unavailable" },
			{ status: 503, headers }
		);
	}
}
