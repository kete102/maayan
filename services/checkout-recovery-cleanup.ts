import "server-only";

import { z } from "zod";
import { getSupabase } from "@/lib/supabase/server";

const BATCH_SIZE = 100;
const resultSchema = z
	.object({
		links: z.number().int().min(0).max(BATCH_SIZE),
		grants: z.number().int().min(0).max(BATCH_SIZE),
		rateLimits: z.number().int().min(0).max(BATCH_SIZE),
	})
	.strict();

export async function cleanupCheckoutRecovery() {
	const result = await getSupabase().rpc("cleanup_checkout_recovery", {
		p_limit: BATCH_SIZE,
	});
	if (result.error) throw new Error("Recovery cleanup unavailable");
	return resultSchema.parse(result.data);
}
