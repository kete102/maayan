import { z } from "zod";

const monetaryAmountSchema = z.object({
	value: z.string().regex(/^\d+(\.\d{1,2})?$/),
	currency: z.string().length(3),
});

const priceBreakdownSchema = z.object({
	price: monetaryAmountSchema,
	label: z.string(),
	type: z.string(),
});

const shippingQuoteSchema = z.object({
	price: z.object({
		total: monetaryAmountSchema,
		breakdown: z.array(priceBreakdownSchema),
	}),
	lead_time: z.number().nonnegative().nullable(),
	estimated_surcharges: z.array(z.unknown()),
});

const shippingOptionSchema = z.object({
	code: z.string(),
	name: z.string(),
	quote_source: z.string().nullable(),
	quote_error: z.unknown(),
	quotes: z.array(shippingQuoteSchema),
});

export const shippingOptionsResponseSchema = z.object({
	data: z.array(shippingOptionSchema),
});

export type SendcloudShippingOption = z.infer<typeof shippingOptionSchema>;

export type SendcloudShippingQuote = z.infer<typeof shippingQuoteSchema>;

export type SendcloudShippingOptionsResponse = z.infer<
	typeof shippingOptionsResponseSchema
>;
