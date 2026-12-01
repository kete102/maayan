import { CHECKOUT_CONFIG } from "@/consts/checkout";
import type { CheckoutRequest } from "@/schemas/checkout";

// Older versions kept the checkout attempt in browser storage. It is no longer
// read, so remove it instead of leaving personal data behind.
const LEGACY_ATTEMPT_STORAGE_KEY = "maayan_checkout_attempt_v1";

export function checkoutCartError(
	items: { quantity: number }[]
): string | null {
	if (items.length !== 1) {
		return "Para finalizar la compra, deja un solo producto en el carrito.";
	}
	if (
		!Number.isInteger(items[0].quantity) ||
		items[0].quantity < 1 ||
		items[0].quantity > CHECKOUT_CONFIG.maxQuantity
	) {
		return `Puedes comprar hasta ${CHECKOUT_CONFIG.maxQuantity} unidades por pedido.`;
	}
	return null;
}

/**
 * Each storage is acquired and cleared on its own: reading `localStorage` can
 * itself throw when the browser blocks storage.
 */
export function clearLegacyCheckoutAttempt(
	...getStorages: Array<() => Storage>
): void {
	for (const getStorage of getStorages) {
		try {
			getStorage().removeItem(LEGACY_ATTEMPT_STORAGE_KEY);
		} catch {
			// Storage can be unavailable (for example, blocked by the browser).
		}
	}
}

/** A failed checkout request, with the API error code when there is one. */
export class CheckoutRequestError extends Error {
	readonly code: string | undefined;

	constructor(message: string, code?: string) {
		super(message);
		this.name = "CheckoutRequestError";
		this.code = code;
	}
}

/**
 * Codes meaning the attempt id cannot be reused: the details changed, or the
 * previous order is closed. The next submit must start a new attempt.
 */
export function isStaleAttemptError(code: unknown): boolean {
	return (
		code === "CHECKOUT_ATTEMPT_MISMATCH" || code === "CHECKOUT_ATTEMPT_INACTIVE"
	);
}

export async function beginCheckout(
	request: CheckoutRequest,
	requestFetch: typeof fetch = fetch
): Promise<string> {
	const initialized = await requestFetch("/api/checkout/initialize", {
		method: "POST",
	});
	if (!initialized.ok)
		throw new CheckoutRequestError("No se ha podido iniciar la compra.");

	const response = await requestFetch("/api/checkout", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(request),
	});
	const data: unknown = await response.json().catch(() => null);

	if (!response.ok) {
		const body =
			typeof data === "object" && data !== null
				? (data as { code?: unknown; error?: unknown })
				: {};
		throw new CheckoutRequestError(
			typeof body.error === "string"
				? body.error
				: "No se ha podido iniciar la compra.",
			typeof body.code === "string" ? body.code : undefined
		);
	}

	if (
		typeof data !== "object" ||
		data === null ||
		!("checkoutUrl" in data) ||
		typeof data.checkoutUrl !== "string"
	) {
		throw new CheckoutRequestError(
			"No se ha podido recuperar la página de pago."
		);
	}
	const url = new URL(data.checkoutUrl);
	if (url.protocol !== "https:" || url.hostname !== "checkout.stripe.com") {
		throw new CheckoutRequestError(
			"No se ha podido verificar la página de pago."
		);
	}
	return url.href;
}
