import "server-only";

import { TAX_CONFIG } from "@/consts/tax";

export function calculateShippingPrice(netPriceCents: number) {
	if (!Number.isSafeInteger(netPriceCents) || netPriceCents <= 0) {
		throw new Error("Invalid net shipping price");
	}

	const vatRate = TAX_CONFIG.shippingVatRate;
	const vatCents = Math.round((netPriceCents * vatRate) / 100);
	const totalPriceCents = netPriceCents + vatCents;

	return {
		netPriceCents,
		vatRate,
		vatCents,
		totalPriceCents,
	};
}
