import { describe, expect, it, vi } from "vitest";
import {
	beginCheckout,
	checkoutCartError,
	checkoutFingerprint,
	getCheckoutRecovery,
	isSafeInitialCheckoutError,
	migrateCheckoutAttempt,
	readCheckoutAttempt,
	saveCheckoutAttempt,
	withCheckoutLock,
} from "@/lib/checkout-client";
import type { CheckoutRequest } from "@/schemas/checkout";

const request: CheckoutRequest = {
	checkoutAttemptId: "00000000-0000-4000-8000-000000000001",
	adultConfirmed: true,
	productId: "00000000-0000-4000-8000-000000000002",
	quantity: 1,
	country: "ES",
	postalCode: "28001",
	customer: {
		firstName: "Ana",
		lastName: "Test",
		email: "ana@example.com",
		phone: "+34600000000",
	},
	shippingAddress: {
		addressLine1: "Calle 1",
		addressLine2: "",
		city: "Madrid",
		province: "Madrid",
	},
};

function storage(): Storage {
	const values = new Map<string, string>();
	return {
		get length() {
			return values.size;
		},
		clear: () => values.clear(),
		getItem: (key) => values.get(key) ?? null,
		key: (index) => Array.from(values.keys())[index] ?? null,
		removeItem: (key) => {
			values.delete(key);
		},
		setItem: (key, value) => {
			values.set(key, value);
		},
	};
}

describe("checkout client safety", () => {
	it("requires exactly one product and at most two units without modifying the cart", () => {
		expect(checkoutCartError([])).not.toBeNull();
		expect(
			checkoutCartError([{ quantity: 1 }, { quantity: 1 }])
		).not.toBeNull();
		expect(checkoutCartError([{ quantity: 3 }])).not.toBeNull();
		expect(checkoutCartError([{ quantity: 1.5 }])).not.toBeNull();
		expect(checkoutCartError([{ quantity: 2 }])).toBeNull();
	});
	it("binds the fingerprint to checkout details but not the attempt id", async () => {
		const fingerprint = await checkoutFingerprint(request);
		expect(
			await checkoutFingerprint({
				...request,
				checkoutAttemptId: "00000000-0000-4000-8000-000000000003",
			})
		).toBe(fingerprint);
		expect(await checkoutFingerprint({ ...request, quantity: 2 })).not.toBe(
			fingerprint
		);
		expect(
			await checkoutFingerprint({
				...request,
				customer: { ...request.customer, email: "other@example.com" },
			})
		).not.toBe(fingerprint);
	});
	it("preserves fingerprints made before adult confirmation was added", async () => {
		const {
			checkoutAttemptId: _id,
			adultConfirmed: _adult,
			...previousPayload
		} = request;
		void _id;
		void _adult;
		const digest = await crypto.subtle.digest(
			"SHA-256",
			new TextEncoder().encode(JSON.stringify(previousPayload))
		);
		const previousFingerprint = Array.from(new Uint8Array(digest), (byte) =>
			byte.toString(16).padStart(2, "0")
		).join("");
		expect(await checkoutFingerprint(request)).toBe(previousFingerprint);
	});
	it("persists only attempt id and fingerprint and rejects corrupt recovery data", async () => {
		const store = storage();
		const attempt = {
			id: request.checkoutAttemptId,
			fingerprint: await checkoutFingerprint(request),
		};
		saveCheckoutAttempt(store, attempt);
		expect(readCheckoutAttempt(store)).toEqual(attempt);
		expect(store.getItem("maayan_checkout_attempt_v1")).not.toContain(
			request.customer.email
		);
		store.setItem("maayan_checkout_attempt_v1", "{}");
		expect(() => readCheckoutAttempt(store)).toThrow();
	});
	it("only recognizes definitive pre-order errors for a first attempt", () => {
		expect(isSafeInitialCheckoutError("INVALID_DISCOUNT_CODE")).toBe(true);
		expect(isSafeInitialCheckoutError("PAYMENT_SERVICE_UNAVAILABLE")).toBe(
			false
		);
		expect(isSafeInitialCheckoutError("CHECKOUT_FAILED")).toBe(false);
		expect(isSafeInitialCheckoutError("CHECKOUT_ATTEMPT_MISMATCH")).toBe(false);
	});
	it("retains the original attempt after a lost response and retries with the same id", async () => {
		const store = storage();
		const send = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(new Response(null, { status: 204 }))
			.mockImplementationOnce(async () => {
				expect(readCheckoutAttempt(store)?.id).toBe(request.checkoutAttemptId);
				throw new TypeError("network failure");
			})
			.mockResolvedValueOnce(new Response(null, { status: 204 }))
			.mockResolvedValueOnce(
				Response.json({ checkoutUrl: "https://checkout.stripe.com/c/pay/test" })
			);
		await expect(beginCheckout(request, store, send)).rejects.toThrow();
		expect(readCheckoutAttempt(store)?.id).toBe(request.checkoutAttemptId);
		await expect(beginCheckout(request, store, send)).resolves.toBe(
			"https://checkout.stripe.com/c/pay/test"
		);
		expect(
			JSON.parse(String(send.mock.calls[3][1]?.body)).checkoutAttemptId
		).toBe(request.checkoutAttemptId);
	});
	it("blocks changed data before making a request", async () => {
		const store = storage();
		saveCheckoutAttempt(store, {
			id: request.checkoutAttemptId,
			fingerprint: await checkoutFingerprint(request),
		});
		const send = vi.fn<typeof fetch>();
		await expect(
			beginCheckout({ ...request, quantity: 2 }, store, send)
		).rejects.toThrow("otros datos");
		expect(send).not.toHaveBeenCalled();
	});
	it("clears a definitive rejection only on the first attempt", async () => {
		const store = storage();
		const rejected = () =>
			Response.json(
				{ code: "INVALID_DISCOUNT_CODE", error: "Código inválido" },
				{ status: 422 }
			);
		const send = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(new Response(null, { status: 204 }))
			.mockResolvedValueOnce(rejected())
			.mockResolvedValueOnce(new Response(null, { status: 204 }))
			.mockResolvedValueOnce(rejected());
		await expect(beginCheckout(request, store, send)).rejects.toThrow(
			"Código inválido"
		);
		expect(readCheckoutAttempt(store)).toBeNull();
		saveCheckoutAttempt(store, {
			id: request.checkoutAttemptId,
			fingerprint: await checkoutFingerprint(request),
		});
		await expect(beginCheckout(request, store, send)).rejects.toThrow(
			"Código inválido"
		);
		expect(readCheckoutAttempt(store)).not.toBeNull();
	});
	it("retains the attempt and rejects a non-Stripe redirect", async () => {
		const store = storage();
		const send = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(new Response(null, { status: 204 }))
			.mockResolvedValueOnce(
				Response.json({
					checkoutUrl: "https://checkout.stripe.com.example.org/pay",
				})
			);
		await expect(beginCheckout(request, store, send)).rejects.toThrow(
			"verificar"
		);
		expect(readCheckoutAttempt(store)).not.toBeNull();
	});
	it("migrates a tab-local attempt without overwriting a different shared attempt", async () => {
		const shared = storage();
		const tab = storage();
		const attempt = {
			id: request.checkoutAttemptId,
			fingerprint: await checkoutFingerprint(request),
		};
		saveCheckoutAttempt(tab, attempt);
		expect(migrateCheckoutAttempt(shared, tab)).toEqual(attempt);
		expect(readCheckoutAttempt(shared)).toEqual(attempt);
		expect(readCheckoutAttempt(tab)).toBeNull();
		saveCheckoutAttempt(tab, {
			...attempt,
			id: "00000000-0000-4000-8000-000000000003",
		});
		expect(() => migrateCheckoutAttempt(shared, tab)).toThrow("distintas");
		expect(readCheckoutAttempt(shared)).toEqual(attempt);
		expect(readCheckoutAttempt(tab)).not.toBeNull();
	});
	it("fails closed if browser locking is unavailable or another tab holds the lock", async () => {
		await expect(
			withCheckoutLock(async () => "done", null as unknown as LockManager)
		).rejects.toThrow("navegador");
		const locks = {
			request: async (
				_name: string,
				_options: unknown,
				callback: (lock: null) => Promise<unknown>
			) => callback(null),
		} as unknown as LockManager;
		const operation = vi.fn(async () => "done");
		await expect(withCheckoutLock(operation, locks)).rejects.toThrow(
			"otra pestaña"
		);
		expect(operation).not.toHaveBeenCalled();
	});
	it("only accepts a trusted Stripe URL from recovery", async () => {
		const send = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(
				Response.json({
					state: "open",
					checkoutUrl: "https://checkout.stripe.com/c/pay/test",
				})
			)
			.mockResolvedValueOnce(
				Response.json({
					state: "open",
					checkoutUrl: "https://checkout.stripe.com.example.org",
				})
			)
			.mockResolvedValueOnce(Response.json({ state: "needs_review" }));
		expect(await getCheckoutRecovery(request.checkoutAttemptId, send)).toEqual({
			state: "open",
			checkoutUrl: "https://checkout.stripe.com/c/pay/test",
		});
		await expect(
			getCheckoutRecovery(request.checkoutAttemptId, send)
		).rejects.toThrow("verificar");
		expect(await getCheckoutRecovery(request.checkoutAttemptId, send)).toEqual({
			state: "needs_review",
		});
	});
	it("serializes two tabs before either can select a new attempt", async () => {
		const store = storage();
		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		let tail = Promise.resolve();
		const locks = {
			request: (
				_name: string,
				_options: unknown,
				callback: (lock: object) => Promise<unknown>
			) => {
				const running = tail.then(() => callback({}));
				tail = running.then(
					() => undefined,
					() => undefined
				);
				return running;
			},
		} as unknown as LockManager;
		const first = withCheckoutLock(async () => {
			saveCheckoutAttempt(store, {
				id: request.checkoutAttemptId,
				fingerprint: await checkoutFingerprint(request),
			});
			await gate;
		}, locks);
		const second = withCheckoutLock(
			async () => readCheckoutAttempt(store)?.id,
			locks
		);
		release();
		await first;
		expect(await second).toBe(request.checkoutAttemptId);
	});
});
