import "server-only";

import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import type { Product } from "@/lib/products";
import { cache } from "react";

/** Read public product data and available stock; never expose service credentials. */
export const getStorefrontProduct = cache(
	async (slug: string): Promise<Product | null> => {
		const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
		const key =
			process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
			process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
		if (!url || !key) return null;
		try {
			const client = createClient<Database>(url, key, {
				auth: {
					autoRefreshToken: false,
					persistSession: false,
					detectSessionInUrl: false,
				},
				global: {
					fetch: (input, init) =>
						fetch(input, {
							...init,
							cache: "no-store",
							signal: init?.signal
								? AbortSignal.any([init.signal, AbortSignal.timeout(5000)])
								: AbortSignal.timeout(5000),
						}),
				},
			});
			const { data, error } = await client
				.rpc("get_storefront_product", { p_slug: slug })
				.maybeSingle();
			if (error) throw new Error("Storefront product unavailable");
			if (!data) return null;
			if (
				!data.active ||
				data.slug !== slug ||
				data.specs === null ||
				!Number.isSafeInteger(data.stock) ||
				data.stock < 0 ||
				!Number.isSafeInteger(data.price_cents) ||
				data.price_cents <= 0
			)
				throw new Error("Invalid storefront product");
			return { ...data, specs: data.specs };
		} catch {
			console.error("Storefront product unavailable");
			return null;
		}
	}
);
