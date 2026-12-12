import "server-only";

import { getSupabaseApiEnv } from "@/config/env/server";
import type { Database } from "@/lib/database.types";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const REQUEST_TIMEOUT_MS = 5000;

function fetchWithTimeout(
	input: RequestInfo | URL,
	init?: RequestInit
): Promise<Response> {
	const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);

	const signal = init?.signal
		? AbortSignal.any([init.signal, timeout])
		: timeout;

	return fetch(input, {
		...init,
		signal,
	});
}

let client: SupabaseClient<Database> | undefined;

export function getSupabase(): SupabaseClient<Database> {
	if (client) {
		return client;
	}

	const { supabaseUrl, supabaseSecretKey } = getSupabaseApiEnv();

	client = createClient<Database>(supabaseUrl, supabaseSecretKey, {
		auth: {
			autoRefreshToken: false,
			persistSession: false,
			detectSessionInUrl: false,
		},
		global: {
			fetch: fetchWithTimeout,
		},
	});

	return client;
}
