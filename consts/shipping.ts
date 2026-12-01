export const SHIPPING_CONFIG = {
	carrier: "correos",
	shippingOptionCode: "correos:standard",
	country: "ES",
	excludedPostalCodePrefixes: [
		"07", // Baleares
		"35", // Las Palmas
		"38", // Santa Cruz de Tenerife
		"51", // Ceuta
		"52", // Melilla
	],
	parcel: {
		weightGrams: 831,
		lengthCm: 25,
		widthCm: 17,
		heightCm: 4,
	},
} as const;
