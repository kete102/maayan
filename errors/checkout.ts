export const CHECKOUT_ERRORS = {
	PRODUCT_UNAVAILABLE: {
		status: 404,
		message: "Este producto no está disponible.",
	},
	INSUFFICIENT_STOCK: {
		status: 409,
		message: "No hay suficientes unidades disponibles.",
	},
	INVALID_DISCOUNT_CODE: {
		status: 422,
		message: "El código de descuento no es válido.",
	},
	DISCOUNT_CODE_EXPIRED: {
		status: 422,
		message: "El código de descuento ha caducado.",
	},
	DISCOUNT_CODE_USED: {
		status: 409,
		message: "Este código de descuento ya se ha utilizado.",
	},
	DISCOUNT_CODE_RESERVED: {
		status: 409,
		message: "Este código está reservado en otra compra.",
	},
	CHECKOUT_ATTEMPT_MISMATCH: {
		status: 409,
		message: "Los datos de la compra han cambiado.",
	},
	CHECKOUT_ATTEMPT_INACTIVE: {
		status: 409,
		message: "Esta sesión de compra ya no está disponible.",
	},
	INVALID_CHECKOUT_CREDENTIALS: {
		status: 403,
		message: "No se puede acceder a esta sesión de compra.",
	},
	SHIPPING_UNAVAILABLE: {
		status: 422,
		message: "No podemos realizar el envío a esta dirección.",
	},
	CHECKOUT_SESSION_EXPIRED: {
		status: 409,
		message: "La sesión de compra ha caducado.",
	},
	CHECKOUT_FAILED: {
		status: 500,
		message: "No se ha podido iniciar la compra. Inténtalo de nuevo.",
	},
	PAYMENT_SERVICE_UNAVAILABLE: {
		status: 503,
		message:
			"El servicio de pago no está disponible en este momento. Inténtalo de nuevo.",
	},

	CHECKOUT_SESSION_COMPLETED: {
		status: 409,
		message: "Esta sesión de compra ya se ha completado.",
	},
	SHIPPING_SERVICE_UNAVAILABLE: {
		status: 503,
		message:
			"No podemos calcular los gastos de envío en este momento. Inténtalo de nuevo.",
	},
} as const;

export type CheckoutErrorCode = keyof typeof CHECKOUT_ERRORS;

export class CheckoutError extends Error {
	readonly code: CheckoutErrorCode;
	readonly status: number;

	constructor(code: CheckoutErrorCode, options?: ErrorOptions) {
		const definition = CHECKOUT_ERRORS[code];

		super(definition.message, options);

		this.name = "CheckoutError";
		this.code = code;
		this.status = definition.status;
	}
}
