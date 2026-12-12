import * as z from "zod";

const ClientEnvSchema = z.object({
	supabaseURL: z.url("Missing NEXT_PUBLIC_SUPABASE_URL"),
	supabasePublishableKey: z
		.string("Missing NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY")
		.trim()
		.min(1),
	stripePublishableKey: z
		.string("Missing NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY")
		.trim()
		.min(1),
});

type RawClientEnv = Record<
	keyof z.input<typeof ClientEnvSchema>,
	string | undefined
>;

const rawClientEnv = {
	supabaseURL: process.env.NEXT_PUBLIC_SUPABASE_URL,
	supabasePublishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
	stripePublishableKey: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY,
} satisfies RawClientEnv;

export const clientEnvConfig = ClientEnvSchema.parse(rawClientEnv);

export type ClientEnv = z.infer<typeof ClientEnvSchema>;
