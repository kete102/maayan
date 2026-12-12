import "server-only";

import { SHIPPING_CONFIG } from "@/consts/shipping";
import { CheckoutError } from "@/errors/checkout";
import { SendcloudError } from "@/errors/sendcloud";
import { sendcloudRequest } from "@/lib/sendcloud";
import { shippingOptionsResponseSchema } from "@/schemas/sendcloud";
import {
	shippingQuoteRequestSchema,
	type ShippingQuoteRequest,
} from "@/schemas/shipping";
import { calculateShippingPrice } from "@/services/shipping-pricing";
import { getSencloudOriginPostalCodeEnv } from "@/config/env/server";

function buildParcel() {
	const parcel = SHIPPING_CONFIG.parcel;

	return {
		weight: {
			value: String(parcel.weightGrams / 1000),
			unit: "kg",
		},
		dimensions: {
			length: String(parcel.lengthCm),
			width: String(parcel.widthCm),
			height: String(parcel.heightCm),
			unit: "cm",
		},
	};
}

export async function getShippingQuote(input: ShippingQuoteRequest) {
	const request = shippingQuoteRequestSchema.parse(input);

	const originPostalCode =
		getSencloudOriginPostalCodeEnv().sendlcoudOriginPostalCode;

	if (!originPostalCode) {
		throw new Error("Missing Sendcloud origin postal code");
	}

	const payload = {
		from_address: {
			country_code: SHIPPING_CONFIG.country,
			postal_code: originPostalCode,
		},
		to_address: {
			country_code: request.country,
			postal_code: request.postalCode,
		},
		parcels: Array.from({ length: request.quantity }, () => buildParcel()),
		carrier_code: SHIPPING_CONFIG.carrier,
		functionalities: {
			last_mile: "home_delivery",
			...(request.quantity > 1 && { multicollo: true }),
		},
		calculate_quotes: true,
	};

	let response: unknown;

	try {
		response = await sendcloudRequest("/shipping-options", {
			method: "POST",
			body: JSON.stringify(payload),
		});
	} catch (error) {
		if (error instanceof SendcloudError) {
			throw new CheckoutError("SHIPPING_SERVICE_UNAVAILABLE", {
				cause: error,
			});
		}

		throw error;
	}

	const { data } = shippingOptionsResponseSchema.parse(response);

	const matchingOptions = data.filter(
		(option) => option.code === SHIPPING_CONFIG.shippingOptionCode
	);

	if (matchingOptions.length === 0) {
		throw new CheckoutError("SHIPPING_UNAVAILABLE");
	}

	const option = matchingOptions.find((option) => option.quote_error === null);

	if (!option) {
		throw new CheckoutError("SHIPPING_SERVICE_UNAVAILABLE");
	}

	if (option.quotes.length !== request.quantity) {
		throw new Error("Unexpected number of shipping quotes");
	}

	const parcels = option.quotes.map((quote, index) => {
		if (quote.price.total.currency !== "EUR") {
			throw new Error("Unsupported shipping currency");
		}

		const netPriceCents = Math.round(Number(quote.price.total.value) * 100);

		if (!Number.isSafeInteger(netPriceCents) || netPriceCents <= 0) {
			throw new Error("Invalid shipping price");
		}

		return {
			parcelNumber: index + 1,
			netPriceCents,
			estimatedTransitHours: quote.lead_time,
		};
	});

	const netPriceCents = parcels.reduce(
		(total, parcel) => total + parcel.netPriceCents,
		0
	);

	if (!Number.isSafeInteger(netPriceCents)) {
		throw new Error("Invalid total shipping price");
	}

	const estimatedTransitHours = parcels.some(
		(parcel) => parcel.estimatedTransitHours === null
	)
		? null
		: Math.max(...parcels.map((parcel) => parcel.estimatedTransitHours ?? 0));

	const pricing = calculateShippingPrice(netPriceCents);

	return {
		carrier: SHIPPING_CONFIG.carrier,
		shippingOptionCode: option.code,
		name: option.name,
		country: request.country,
		postalCode: request.postalCode,
		quantity: request.quantity,
		currency: "EUR" as const,
		pricing,
		estimatedTransitHours,
		parcels,
	};
}
