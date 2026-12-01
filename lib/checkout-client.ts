import { CHECKOUT_CONFIG } from "@/consts/checkout";
import type { CheckoutRequest } from "@/schemas/checkout";

export const CHECKOUT_ATTEMPT_STORAGE_KEY = "maayan_checkout_attempt_v1";
const CHECKOUT_LOCK_NAME = "maayan_checkout_v1";

type Attempt = { id: string; fingerprint: string | null };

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

export function readCheckoutAttempt(storage: Storage): Attempt | null {
	const raw = storage.getItem(CHECKOUT_ATTEMPT_STORAGE_KEY);
	if (raw === null) return null;
	const attempt: unknown = JSON.parse(raw);
	if (
		typeof attempt !== "object" ||
		attempt === null ||
		!("id" in attempt) ||
		typeof attempt.id !== "string" ||
		!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
			attempt.id
		) ||
		!("fingerprint" in attempt) ||
		(attempt.fingerprint !== null &&
			(typeof attempt.fingerprint !== "string" ||
				!/^[0-9a-f]{64}$/.test(attempt.fingerprint)))
	)
		throw new Error("Invalid saved checkout attempt");
	return { id: attempt.id, fingerprint: attempt.fingerprint };
}

export async function checkoutFingerprint(
	request: CheckoutRequest
): Promise<string> {
	// Do not persist the customer's personal details in browser storage.
	// This confirmation is required for every request but is not an order detail.
	// Excluding it preserves fingerprints of attempts created before it existed.
	const {
		checkoutAttemptId: _id,
		adultConfirmed: _adultConfirmed,
		...payload
	} = request;
	void _id;
	void _adultConfirmed;
	const bytes = new TextEncoder().encode(JSON.stringify(payload));
	const hash = await crypto.subtle.digest("SHA-256", bytes);
	return Array.from(new Uint8Array(hash), (byte) =>
		byte.toString(16).padStart(2, "0")
	).join("");
}

export function saveCheckoutAttempt(storage: Storage, attempt: Attempt): void {
	storage.setItem(CHECKOUT_ATTEMPT_STORAGE_KEY, JSON.stringify(attempt));
	const saved = readCheckoutAttempt(storage);
	if (
		!saved ||
		saved.id !== attempt.id ||
		saved.fingerprint !== attempt.fingerprint
	) {
		throw new Error("Checkout attempt could not be saved");
	}
}

/** Hold this lock whenever reading or changing the shared checkout attempt. */
export async function withCheckoutLock<T>(
	operation: () => Promise<T>,
	locks: LockManager | undefined = globalThis.navigator?.locks
): Promise<T> {
	if (!locks)
		throw new Error(
			"Este navegador no permite recuperar la compra de forma segura. Contacta con info@maayan.shop."
		);
	return locks.request(
		CHECKOUT_LOCK_NAME,
		{ ifAvailable: false },
		async (lock) => {
			if (!lock)
				throw new Error(
					"Hay otra pestaña gestionando la compra. Espera y vuelve a intentarlo."
				);
			return operation();
		}
	);
}

/** Migrate a pre-existing tab-local attempt without overwriting a different one. */
export function migrateCheckoutAttempt(
	shared: Storage,
	tab: Storage
): Attempt | null {
	const existing = readCheckoutAttempt(shared);
	const old = readCheckoutAttempt(tab);
	if (
		existing &&
		old &&
		(existing.id !== old.id || existing.fingerprint !== old.fingerprint)
	) {
		throw new Error(
			"Hay compras distintas pendientes en este navegador. Contacta con info@maayan.shop antes de continuar."
		);
	}
	if (!existing && old) saveCheckoutAttempt(shared, old);
	if (old) tab.removeItem(CHECKOUT_ATTEMPT_STORAGE_KEY);
	return existing ?? old;
}

export type ClientRecovery =
	| { state: "open"; checkoutUrl: string }
	| { state: "paid" | "refunded" | "cancelled" | "needs_review" };

export async function getCheckoutRecovery(
	id: string,
	requestFetch: typeof fetch = fetch
): Promise<ClientRecovery> {
	const response = await requestFetch("/api/checkout/recover", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ checkoutAttemptId: id }),
	});
	if (!response.ok)
		throw new Error(
			"No se puede consultar la compra ahora. Inténtalo más tarde."
		);
	const data: unknown = await response.json();
	if (typeof data !== "object" || data === null || !("state" in data))
		throw new Error("No se puede consultar la compra ahora.");
	if (
		data.state === "paid" ||
		data.state === "refunded" ||
		data.state === "cancelled" ||
		data.state === "needs_review"
	)
		return { state: data.state };
	if (
		data.state === "open" &&
		"checkoutUrl" in data &&
		typeof data.checkoutUrl === "string"
	) {
		const url = new URL(data.checkoutUrl);
		if (url.protocol === "https:" && url.hostname === "checkout.stripe.com")
			return { state: "open", checkoutUrl: url.href };
	}
	throw new Error(
		"No se puede verificar la compra. Contacta con info@maayan.shop."
	);
}

// These errors are produced before a new order can be created. Never clear a
// previously ambiguous attempt based on a later response.
export function isSafeInitialCheckoutError(code: unknown): boolean {
	return (
		typeof code === "string" &&
		[
			"INVALID_ORIGIN",
			"CHECKOUT_DISABLED",
			"INVALID_JSON",
			"INVALID_CHECKOUT_DETAILS",
			"CHECKOUT_NOT_INITIALIZED",
			"PRODUCT_UNAVAILABLE",
			"INSUFFICIENT_STOCK",
			"INVALID_DISCOUNT_CODE",
			"DISCOUNT_CODE_EXPIRED",
			"DISCOUNT_CODE_USED",
			"DISCOUNT_CODE_RESERVED",
			"SHIPPING_UNAVAILABLE",
			"SHIPPING_SERVICE_UNAVAILABLE",
		].includes(code)
	);
}

export async function beginCheckout(
	request: CheckoutRequest,
	storage: Storage,
	requestFetch: typeof fetch = fetch,
	onAttemptChange: (exists: boolean) => void = () => {}
): Promise<string> {
	const existing = readCheckoutAttempt(storage);
	const fingerprint = await checkoutFingerprint(request);
	if (
		existing &&
		(existing.id !== request.checkoutAttemptId ||
			existing.fingerprint !== fingerprint)
	) {
		throw new Error(
			"Ya hay una compra iniciada con otros datos. Para evitar un pedido duplicado, recupera los datos originales o contacta con info@maayan.shop."
		);
	}
	const initialized = await requestFetch("/api/checkout/initialize", {
		method: "POST",
	});
	if (!initialized.ok)
		throw new Error("No se ha podido iniciar la compra. Inténtalo de nuevo.");
	// Persist before sending: even a lost response may have created an order.
	saveCheckoutAttempt(storage, { id: request.checkoutAttemptId, fingerprint });
	onAttemptChange(true);
	const response = await requestFetch("/api/checkout", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(request),
	});
	const data: unknown = await response.json();
	if (!response.ok) {
		const body =
			typeof data === "object" && data !== null
				? (data as { code?: unknown; error?: unknown })
				: {};
		if (!existing && isSafeInitialCheckoutError(body.code)) {
			storage.removeItem(CHECKOUT_ATTEMPT_STORAGE_KEY);
			onAttemptChange(false);
		}
		throw new Error(
			typeof body.error === "string"
				? body.error
				: "No se ha podido iniciar la compra. Inténtalo de nuevo con los mismos datos."
		);
	}
	if (
		typeof data !== "object" ||
		data === null ||
		!("checkoutUrl" in data) ||
		typeof data.checkoutUrl !== "string"
	) {
		throw new Error(
			"No se ha podido recuperar la sesión de pago. Inténtalo con los mismos datos."
		);
	}
	const url = new URL(data.checkoutUrl);
	if (url.protocol !== "https:" || url.hostname !== "checkout.stripe.com") {
		throw new Error(
			"No se ha podido verificar la página de pago. Contacta con info@maayan.shop."
		);
	}
	return url.href;
}
