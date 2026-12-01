"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useCart } from "@/components/cart/cart-provider";
import { CheckoutRecovery } from "@/components/checkout/checkout-recovery";
import {
	beginCheckout,
	CHECKOUT_ATTEMPT_STORAGE_KEY,
	checkoutCartError,
	migrateCheckoutAttempt,
	readCheckoutAttempt,
	withCheckoutLock,
} from "@/lib/checkout-client";
import { formatPrice } from "@/lib/money";
import { checkoutRequestSchema } from "@/schemas/checkout";
import { shippingQuoteRequestSchema } from "@/schemas/shipping";

const inputClass =
	"border-border rounded-control w-full border bg-transparent px-4 py-3";

function Field({
	label,
	name,
	type = "text",
	autoComplete,
	required = true,
	maxLength,
}: {
	label: string;
	name: string;
	type?: string;
	autoComplete?: string;
	required?: boolean;
	maxLength?: number;
}) {
	return (
		<label className="block space-y-2 text-sm">
			<span>{label}</span>
			<input
				className={inputClass}
				name={name}
				type={type}
				autoComplete={autoComplete}
				required={required}
				maxLength={maxLength}
			/>
		</label>
	);
}

export function CheckoutForm() {
	const { items, subtotal, hydrated } = useCart();
	const [postalCode, setPostalCode] = useState("");
	const [quote, setQuote] = useState<{ key: string; cents: number } | null>(
		null
	);
	const [quoteError, setQuoteError] = useState("");
	const [quoteRetry, setQuoteRetry] = useState(0);
	const [error, setError] = useState("");
	const [storageReady, setStorageReady] = useState(false);
	const [attemptId, setAttemptId] = useState<string | null>(null);
	const hasAttempt = attemptId !== null;
	const [submitting, setSubmitting] = useState(false);
	const submittingRef = useRef(false);
	const item = items.length === 1 ? items[0] : undefined;
	const cartError = checkoutCartError(items);
	const quoteKey = `${postalCode.trim()}:${item?.quantity ?? 0}`;
	const currentQuote = quote?.key === quoteKey ? quote : null;
	const shippingValidation = shippingQuoteRequestSchema.safeParse({
		country: "ES",
		postalCode,
		quantity: item?.quantity,
	});
	const postalError =
		postalCode.length === 5 && !shippingValidation.success
			? shippingValidation.error.issues.find(
					(issue) => issue.path[0] === "postalCode"
				)?.message
			: undefined;

	useEffect(() => {
		let active = true;
		async function initialize() {
			try {
				const attempt = await withCheckoutLock(async () =>
					migrateCheckoutAttempt(localStorage, sessionStorage)
				);
				if (active) {
					setAttemptId(attempt?.id ?? null);
					setStorageReady(true);
				}
			} catch (caught) {
				if (active)
					setError(
						caught instanceof Error
							? caught.message
							: "No se puede recuperar la compra en este navegador. Contacta con info@maayan.shop."
					);
			}
		}
		function onStorage(event: StorageEvent) {
			if (event.key !== CHECKOUT_ATTEMPT_STORAGE_KEY && event.key !== null)
				return;
			try {
				setAttemptId(readCheckoutAttempt(localStorage)?.id ?? null);
			} catch {
				setStorageReady(false);
				setError(
					"No se puede recuperar la compra en este navegador. Contacta con info@maayan.shop."
				);
			}
		}
		void initialize();
		window.addEventListener("storage", onStorage);
		return () => {
			active = false;
			window.removeEventListener("storage", onStorage);
		};
	}, []);

	useEffect(() => {
		const parsed = shippingQuoteRequestSchema.safeParse({
			country: "ES",
			postalCode,
			quantity: item?.quantity,
		});
		if (!parsed.success || cartError) return;
		const controller = new AbortController();
		const timer = window.setTimeout(async () => {
			setQuoteError("");
			try {
				const response = await fetch("/api/shipping/quote", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify(parsed.data),
					signal: controller.signal,
				});
				const data: unknown = await response.json();
				if (
					!response.ok ||
					typeof data !== "object" ||
					data === null ||
					!("pricing" in data) ||
					typeof data.pricing !== "object" ||
					data.pricing === null ||
					!("totalPriceCents" in data.pricing) ||
					typeof data.pricing.totalPriceCents !== "number" ||
					!Number.isSafeInteger(data.pricing.totalPriceCents) ||
					data.pricing.totalPriceCents < 0
				)
					throw new Error("Invalid quote");
				if (!controller.signal.aborted)
					setQuote({ key: quoteKey, cents: data.pricing.totalPriceCents });
			} catch {
				if (!controller.signal.aborted)
					setQuoteError(
						"No hemos podido calcular el envío. Comprueba el código postal o inténtalo de nuevo."
					);
			}
		}, 500);
		return () => {
			window.clearTimeout(timer);
			controller.abort();
		};
	}, [postalCode, item?.quantity, cartError, quoteKey, quoteRetry]);

	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (submittingRef.current || !item || cartError || !storageReady) return;
		submittingRef.current = true;
		setSubmitting(true);
		setError("");
		try {
			const form = new FormData(event.currentTarget);
			const value = (name: string) => String(form.get(name) ?? "");
			const url = await withCheckoutLock(async () => {
				const existing = migrateCheckoutAttempt(localStorage, sessionStorage);
				if (!existing && !currentQuote)
					throw new Error(
						"Espera a que se calcule el envío antes de continuar."
					);
				const id = existing?.id ?? crypto.randomUUID();
				const parsed = checkoutRequestSchema.safeParse({
					checkoutAttemptId: id,
					adultConfirmed: form.get("adultConfirmed") === "on",
					productId: item.product.id,
					quantity: item.quantity,
					country: "ES",
					postalCode,
					...(value("discountCode").trim()
						? { discountCode: value("discountCode") }
						: {}),
					customer: {
						firstName: value("firstName"),
						lastName: value("lastName"),
						email: value("email"),
						phone: value("phone"),
					},
					shippingAddress: {
						addressLine1: value("addressLine1"),
						addressLine2: value("addressLine2"),
						city: value("city"),
						province: value("province"),
					},
				});
				if (!parsed.success)
					throw new Error(
						parsed.error.issues[0]?.message ?? "Revisa los datos de la compra."
					);
				return beginCheckout(parsed.data, localStorage, fetch, (exists) =>
					setAttemptId(exists ? id : null)
				);
			});
			window.location.assign(url);
		} catch (caught) {
			setError(
				caught instanceof Error && !(caught instanceof TypeError)
					? caught.message
					: "No se ha podido iniciar la compra. Inténtalo con los mismos datos."
			);
		} finally {
			submittingRef.current = false;
			setSubmitting(false);
		}
	}

	if (!hydrated)
		return (
			<p
				className="p-8"
				role="status"
			>
				Cargando carrito…
			</p>
		);
	if (!item || cartError)
		return (
			<section className="mx-auto max-w-2xl space-y-5 px-6 py-16">
				<h1 className="type-h2">Finalizar compra</h1>
				{attemptId && (
					<CheckoutRecovery
						key={attemptId}
						attemptId={attemptId}
						onCleared={() => setAttemptId(null)}
					/>
				)}
				{error && <p role="alert">{error}</p>}
				<p>{items.length ? cartError : "Tu carrito está vacío."}</p>
				<Link
					className="block underline"
					href="/checkout/recover"
				>
					Recuperar una compra por correo
				</Link>
				<Link
					className="underline"
					href="/cart"
				>
					Volver al carrito
				</Link>
			</section>
		);

	return (
		<section className="mx-auto w-full max-w-6xl px-6 py-12">
			<h1 className="type-h2">Finalizar compra</h1>
			<p className="text-muted-foreground mt-3">
				Compra como invitado. Solo realizamos envíos a España peninsular.
			</p>
			<p className="mt-3 text-sm">
				Si ya has iniciado una compra en otro dispositivo,{" "}
				<Link
					className="underline"
					href="/checkout/recover"
				>
					recupérala por correo
				</Link>{" "}
				antes de crear otra.
			</p>
			{attemptId && (
				<div className="mt-8">
					<CheckoutRecovery
						key={attemptId}
						attemptId={attemptId}
						onCleared={() => setAttemptId(null)}
					/>
				</div>
			)}
			<form
				onSubmit={submit}
				className="mt-10 grid gap-12 lg:grid-cols-[1.4fr_1fr]"
			>
				<div className="space-y-8">
					<fieldset className="space-y-4">
						<legend className="type-h3 mb-4">Contacto</legend>
						<Field
							label="Nombre"
							name="firstName"
							autoComplete="given-name"
							maxLength={100}
						/>
						<Field
							label="Apellidos"
							name="lastName"
							autoComplete="family-name"
							maxLength={100}
						/>
						<Field
							label="Correo electrónico"
							name="email"
							type="email"
							autoComplete="email"
							maxLength={254}
						/>
						<Field
							label="Teléfono"
							name="phone"
							type="tel"
							autoComplete="tel"
						/>
					</fieldset>
					<fieldset className="space-y-4">
						<legend className="type-h3 mb-4">Dirección de envío</legend>
						<Field
							label="Dirección"
							name="addressLine1"
							autoComplete="address-line1"
							maxLength={200}
						/>
						<Field
							label="Piso, puerta, etc. (opcional)"
							name="addressLine2"
							autoComplete="address-line2"
							required={false}
							maxLength={200}
						/>
						<label className="block space-y-2 text-sm">
							<span>Código postal</span>
							<input
								className={inputClass}
								name="postalCode"
								autoComplete="postal-code"
								inputMode="numeric"
								maxLength={5}
								required
								aria-invalid={Boolean(postalError)}
								aria-describedby={postalError ? "postal-error" : undefined}
								value={postalCode}
								onChange={(event) => setPostalCode(event.target.value)}
							/>
							{postalError && (
								<span
									id="postal-error"
									role="status"
								>
									{postalError}
								</span>
							)}
						</label>
						<Field
							label="Localidad"
							name="city"
							autoComplete="address-level2"
							maxLength={100}
						/>
						<Field
							label="Provincia"
							name="province"
							autoComplete="address-level1"
							maxLength={100}
						/>
						<p className="text-sm">País: España</p>
					</fieldset>
					<Field
						label="Código de descuento (opcional)"
						name="discountCode"
						required={false}
						maxLength={100}
					/>
					<label className="flex items-start gap-3 text-sm">
						<input
							className="mt-1"
							name="adultConfirmed"
							type="checkbox"
							required
						/>
						<span>Confirmo que soy mayor de 18 años.</span>
					</label>
					<label className="flex items-start gap-3 text-sm">
						<input
							className="mt-1"
							type="checkbox"
							required
						/>
						<span>
							He leído y acepto las{" "}
							<Link
								className="underline"
								href="/terms-and-conditions"
								target="_blank"
							>
								condiciones de compra
							</Link>{" "}
							y la{" "}
							<Link
								className="underline"
								href="/privacy-policy"
								target="_blank"
							>
								política de privacidad
							</Link>
							.
						</span>
					</label>
				</div>
				<aside className="border-border bg-card rounded-surface h-fit space-y-4 border p-8">
					<h2 className="type-h3">Resumen del pedido</h2>
					<p>
						{item.product.name} × {item.quantity}
					</p>
					<div className="flex justify-between gap-4 text-sm">
						<span>Subtotal orientativo</span>
						<span>{formatPrice(subtotal)}</span>
					</div>
					<div className="flex justify-between gap-4 text-sm">
						<span>Envío estimado</span>
						<span>
							{currentQuote ? formatPrice(currentQuote.cents) : "Pendiente"}
						</span>
					</div>
					<p className="text-sm">
						Entrega estimada: 2–3 días hábiles desde la compra, dependiendo del
						transportista.
					</p>
					<p className="text-muted-foreground text-xs">
						El precio, el descuento y el envío definitivos se confirman en la
						página de pago.
					</p>
					<p className="text-muted-foreground text-xs">
						Si la compra se interrumpe, vuelve desde este navegador. Si tienes
						dudas, contacta con info@maayan.shop antes de crear otro pedido.
					</p>
					{quoteError && shippingValidation.success && (
						<div
							className="text-sm"
							role="status"
						>
							<p>{quoteError}</p>
							<button
								className="mt-2 underline"
								type="button"
								onClick={() => setQuoteRetry((value) => value + 1)}
							>
								Volver a calcular
							</button>
						</div>
					)}
					{hasAttempt && (
						<p className="text-sm">
							Hay una compra iniciada en este navegador. Para reintentarlo, usa
							exactamente los mismos datos.
						</p>
					)}
					{error && (
						<p
							className="text-sm"
							role="alert"
						>
							{error}
						</p>
					)}
					<button
						className="type-button bg-primary text-primary-foreground rounded-pill w-full px-6 py-4 disabled:opacity-50"
						type="submit"
						disabled={
							submitting || !storageReady || (!hasAttempt && !currentQuote)
						}
					>
						{submitting ? "Preparando pago…" : "Continuar al pago"}
					</button>
					<Link
						className="block text-center text-sm underline"
						href="/cart"
					>
						Volver al carrito
					</Link>
				</aside>
			</form>
		</section>
	);
}
