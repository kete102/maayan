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

const AppUrlEnvSchema = z.object({
	appUrl: z.url("Invalid or missing APP_URL"),
});

export function getAppUrlEnv() {
	const rawEnv = {
		appUrl: process.env.APP_URL,
	} satisfies RawEnv<typeof AppUrlEnvSchema>;

	return AppUrlEnvSchema.parse(rawEnv);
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
	supabaseUrl: z.url("Missing or invalid PUBLIC_SUPABASE_URL"),
	supabaseSecretKey: z.string("Missing SUPABASE_SECRET_KEY").trim().min(1),
});

export function getSupabaseApiEnv() {
	const rawSupabaseEnv = {
		supabaseUrl: process.env.PUBLIC_SUPABASE_URL,
		supabaseSecretKey: process.env.SUPABASE_SECRET_KEY,
	} satisfies RawEnv<typeof SupabaseApiEnvSchema>;

	return SupabaseApiEnvSchema.parse(rawSupabaseEnv);
}

//Upstash - Redis
const UpstashRedisApiEnvSchema = z.object({
	upstashRedisToken: z.string("Missing UPSTASH_REDIS_REST_TOKEN").trim().min(1),
});

export function getUpstashRedisApiEnv() {
	const rawUpstashEnv = {
		upstashRedisToken: process.env.UPSTASH_REDIS_REST_TOKEN,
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
		resendOrderNotificationEmail: process.env.ORDER_NOTIFICATION_EMAIL,
	} satisfies RawEnv<typeof ResendOrderNotificationEmailEnvSchema>;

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

//Security
const CronEnvSchema = z.object({
	cronSecret: z.string().optional(),
});

export function getCronEnv() {
	const rawEnv = {
		cronSecret: process.env.CRON_SECRET,
	} satisfies RawEnv<typeof CronEnvSchema>;

	return CronEnvSchema.parse(rawEnv);
}

const RateLimitSecurityEnvSchema = z.object({
	rateLimitHashSecret: z.string("Missing RATE_LIMIT_HASH_SECRET").min(1),
});

export function getRateLimitSecurityEnv() {
	const rawEnv = {
		rateLimitHashSecret: process.env.RATE_LIMIT_HASH_SECRET,
	} satisfies RawEnv<typeof RateLimitSecurityEnvSchema>;

	return RateLimitSecurityEnvSchema.parse(rawEnv);
}

const CheckoutRequestEnvSchema = z.object({
	checkoutRequestHashSecret: z
		.string("Missing CHECKOUT_REQUEST_HASH_SECRET")
		.min(1),
});

export function getCheckoutRequestEnv() {
	const rawEnv = {
		checkoutRequestHashSecret: process.env.CHECKOUT_REQUEST_HASH_SECRET,
	} satisfies RawEnv<typeof CheckoutRequestEnvSchema>;

	return CheckoutRequestEnvSchema.parse(rawEnv);
}

const CheckoutAccessTokenEnvSchema = z.object({
	checkoutAccessTokenSecret: z
		.string("Missing CHECKOUT_ACCESS_TOKEN_SECRET")
		.min(1),
});

export function getCheckoutAccessTokenEnv() {
	const rawEnv = {
		checkoutAccessTokenSecret: process.env.CHECKOUT_ACCESS_TOKEN_SECRET,
	} satisfies RawEnv<typeof CheckoutAccessTokenEnvSchema>;

	return CheckoutAccessTokenEnvSchema.parse(rawEnv);
}
