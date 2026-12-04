import "server-only";

import * as z from "zod";

export type RawEnv<T extends z.ZodType> = Record<
	keyof z.input<T>,
	string | undefined
>;

//App environment
const AppEnvSchema = z.object({
	env: z.enum(["development", "preview", "production"]),
});

export function getAppEnv() {
	const rawEnv = {
		env: process.env.APP_ENV,
	} satisfies RawEnv<typeof AppEnvSchema>;

	return AppEnvSchema.parse(rawEnv);
}

//Stripe
const StripeApiEnvSchema = z.object({
	stripeSecretKey: z
		.string("Missing STRIPE_SECRET_KEY")
		.trim()
		.regex(/^(sk|rk)_(test|live)_.+$/, "Invalid Stripe secret key format"),
});

const StripeWebhookEnvSchema = z.object({
	stripeWebhookSecret: z.string("Missing STRIPE_WEBHOOK_SECRET").trim().min(1),
});

const StripeCheckoutEnvSchema = z.object({
	stripeWaitlistCouponID: z
		.string("Missing STRIPE_WAITLIST_COUPON_ID")
		.trim()
		.min(1),
});

const StripeEnvSchema = z.object({
	...StripeApiEnvSchema.shape,
	...StripeWebhookEnvSchema.shape,
	...StripeCheckoutEnvSchema.shape,
});

export function getStripeApiEnv() {
	const rawStripeEnv = {
		stripeSecretKey: process.env.STRIPE_SECRET_KEY,
	} satisfies RawEnv<typeof StripeApiEnvSchema>;

	const result = StripeApiEnvSchema.parse(rawStripeEnv);

	const livemode = result.stripeSecretKey.split("_")[1] === "live";

	return {
		...result,
		livemode,
	};
}

export function getStripeWebhookEnv() {
	const rawStripeEnv = {
		stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
	} satisfies RawEnv<typeof StripeWebhookEnvSchema>;

	return StripeWebhookEnvSchema.parse(rawStripeEnv);
}

export function getStripeCheckoutEnv() {
	const rawStripeEnv = {
		stripeWaitlistCouponID: process.env.STRIPE_WAITLIST_COUPON_ID,
	} satisfies RawEnv<typeof StripeCheckoutEnvSchema>;

	return StripeCheckoutEnvSchema.parse(rawStripeEnv);
}

export function getStripeEnv() {
	const rawStripeEnv = {
		stripeSecretKey: process.env.STRIPE_SECRET_KEY,
		stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
		stripeWaitlistCouponID: process.env.STRIPE_WAITLIST_COUPON_ID,
	} satisfies RawEnv<typeof StripeEnvSchema>;

	return StripeEnvSchema.parse(rawStripeEnv);
}

//Supabase
const SupabaseApiEnvSchema = z.object({
	supabaseSecretKey: z.string("Missing SUPABASE_SECRET_KEY").trim().min(1),
});

export function getSupabaseApiEnv() {
	const rawSupabaseEnv = {
		supabaseSecretKey: process.env.SUPABASE_SECRET_KEY,
	} satisfies RawEnv<typeof SupabaseApiEnvSchema>;

	return SupabaseApiEnvSchema.parse(rawSupabaseEnv);
}

//Upstash - Redis
const UpstashRedisApiEnvSchema = z.object({
	upstashRedisToken: z.string("Missing UPSTASH_REDIS_REST_TOKEN").trim().min(1),
	upstashRedisRateLimitHashSecret: z.url("Missing RATE_LIMIT_HASH_SECRET"),
});

export function getUpstashRedisApiEnv() {
	const rawUpstashEnv = {
		upstashRedisToken: process.env.UPSTASH_REDIS_REST_TOKEN,
		upstashRedisRateLimitHashSecret: process.env.RATE_LIMIT_HASH_SECRET,
	} satisfies RawEnv<typeof UpstashRedisApiEnvSchema>;

	return UpstashRedisApiEnvSchema.parse(rawUpstashEnv);
}

const UpstashRedisUrlEnvSchema = z.object({
	upstashRedisUrl: z.url("Missing UPSTASH_REDIS_REST_URL"),
});

export function getUpstasRedisUrl() {
	const rawUpstashEnv = {
		upstashRedisUrl: process.env.UPSTASH_REDIS_REST_URL,
	} satisfies RawEnv<typeof UpstashRedisUrlEnvSchema>;

	return UpstashRedisUrlEnvSchema.parse(rawUpstashEnv);
}

//Resend
const ResendApiEnvSchema = z.object({
	resendApiKey: z.string("Missing RESEND_API_KEY").trim().min(1),
});

export function getResendApiEnv() {
	const rawResendEnv = {
		resendApiKey: process.env.RESEND_API_KEY,
	} satisfies RawEnv<typeof ResendApiEnvSchema>;

	return ResendApiEnvSchema.parse(rawResendEnv);
}

const ResendEmailFromEnvSchema = z.object({
	resendEmailFrom: z.string("Missing RESEND_EMAIL_FROM").trim().min(1),
});

export function getResendEmailFromEnv() {
	const rawResendEmailFromEnv = {
		resendEmailFrom: process.env.RESEND_EMAIL_FROM,
	} satisfies RawEnv<typeof ResendEmailFromEnvSchema>;

	return ResendEmailFromEnvSchema.parse(rawResendEmailFromEnv);
}

const ResendOrderNotificationEmailEnvSchema = z.object({
	resendOrderNotificationEmail: z.email("Missing ORDER_NOTIFICATION_EMAIL"),
});

export function getResendOrderNotificationEmailEnv() {
	const rawResendOrderNotificationEmailEnv = {
		resendEmailFrom: process.env.ORDER_NOTIFICATION_EMAIL,
	} satisfies RawEnv<typeof ResendEmailFromEnvSchema>;

	return ResendOrderNotificationEmailEnvSchema.parse(
		rawResendOrderNotificationEmailEnv
	);
}

//Sendcloud
const SendcloudApiEnvSchema = z.object({
	sendlocudApiKey: z.string("Missing SENDCLOUD_API_KEY").trim().min(1),
	sendcloudApiSecret: z.string("Missing SENDCLOUD_API_SECRET").trim().min(1),
});

export function getSencloudApiEnv() {
	const rawSendcloudApiEnv = {
		sendlocudApiKey: process.env.SENDCLOUD_API_KEY,
		sendcloudApiSecret: process.env.SENDCLOUD_API_SECRET,
	} satisfies RawEnv<typeof SendcloudApiEnvSchema>;

	return SendcloudApiEnvSchema.parse(rawSendcloudApiEnv);
}

const SendcloudOriginPostalCodeEnvSchema = z.object({
	sendlcoudOriginPostalCode: z
		.string("Missing SENDCLOUD_ORIGIN_POSTAL_CODE")
		.regex(/^\d{5}$/),
});

export function getSencloudOriginPostalCodeEnv() {
	const rawSendcloudOriginPostalCodeEnv = {
		sendlcoudOriginPostalCode: process.env.SENDCLOUD_ORIGIN_POSTAL_CODE,
	} satisfies RawEnv<typeof SendcloudOriginPostalCodeEnvSchema>;

	return SendcloudOriginPostalCodeEnvSchema.parse(
		rawSendcloudOriginPostalCodeEnv
	);
}
