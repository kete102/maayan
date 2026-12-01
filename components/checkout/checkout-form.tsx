"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { useCart } from "@/components/cart/cart-provider";
import {
	checkboxClassName,
	fieldLabelClassName,
	underlineInputClassName,
} from "@/components/ui/form-styles";
import {
	beginCheckout,
	CHECKOUT_ATTEMPT_STORAGE_KEY,
	checkoutCartError,
	migrateCheckoutAttempt,
	readCheckoutAttempt,
	withCheckoutLock,
} from "@/lib/checkout-client";
import { formatPrice } from "@/lib/money";
import { getProductImage } from "@/lib/product-image";
import {
	checkoutRequestSchema,
	DEDICATION_MAX_LENGTH,
} from "@/schemas/checkout";
import { shippingQuoteRequestSchema } from "@/schemas/shipping";

function Field({
	label,
	name,
	type = "text",
	autoComplete,
	required = true,
	maxLength,
	placeholder,
}: {
	label: string;
	name: string;
	type?: string;
	autoComplete?: string;
	required?: boolean;
	maxLength?: number;
	placeholder?: string;
}) {
	return (
		<div>
			<label
				htmlFor={name}
				className={fieldLabelClassName}
			>
				{label}
			</label>
			<input
				id={name}
				className={underlineInputClassName}
				name={name}
				type={type}
				autoComplete={autoComplete}
				required={required}
				maxLength={maxLength}
				placeholder={placeholder}
			/>
		</div>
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
	// Prefilled from the cart; null means "not edited here".
	const [wantsOverride, setWantsOverride] = useState<boolean | null>(null);
	const [dedicationOverride, setDedicationOverride] = useState<string | null>(
		null
	);
	const submittingRef = useRef(false);
	const item = items.length === 1 ? items[0] : undefined;
	const productImage = item ? getProductImage(item.product) : null;
	const wantsDedication = wantsOverride ?? Boolean(item?.dedication);
	const dedication = dedicationOverride ?? item?.dedication ?? "";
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
					...(wantsDedication && value("dedication").trim()
						? { dedication: value("dedication") }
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
				{error && <p role="alert">{error}</p>}
				<p>{items.length ? cartError : "Tu carrito está vacío."}</p>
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
				Solo realizamos envíos a España peninsular.
			</p>
			<form
				onSubmit={submit}
				className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-16"
			>
				<aside
					aria-label="Tu cesta"
					className="bg-card/40 rounded-surface space-y-5 p-5 lg:sticky lg:top-8 lg:col-start-2 lg:row-start-1 lg:p-6"
				>
					<h2 className="type-overline text-muted-foreground">Tu cesta</h2>
					<div className="flex items-center gap-4">
						<div className="bg-muted relative aspect-[3/4] w-16 shrink-0 overflow-hidden">
							{productImage && (
								<Image
									src={productImage}
									alt={item.product.name}
									fill
									sizes="64px"
									className="object-cover"
								/>
							)}
						</div>
						<div className="min-w-0 flex-1">
							<p className="font-serif text-xl leading-tight">
								{item.product.name}
							</p>
							<p className="type-body-sm text-muted-foreground mt-1">
								Cantidad: {item.quantity}
							</p>
							{wantsDedication && dedication.trim() && (
								<p className="type-body-sm text-muted-foreground mt-1 italic">
									Con dedicatoria manuscrita
								</p>
							)}
						</div>
						<p className="font-medium tabular-nums">{formatPrice(subtotal)}</p>
					</div>
				</aside>
				<div className="space-y-10 lg:col-start-1 lg:row-start-1">
					<fieldset className="space-y-6">
						<legend className="type-h3 mb-4">Contacto</legend>
						<Field
							label="Nombre"
							name="firstName"
							placeholder="Tu nombre"
							autoComplete="given-name"
							maxLength={100}
						/>
						<Field
							label="Apellidos"
							name="lastName"
							placeholder="Tus apellidos"
							autoComplete="family-name"
							maxLength={100}
						/>
						<Field
							label="Correo electrónico"
							name="email"
							placeholder="ejemplo@email.com"
							type="email"
							autoComplete="email"
							maxLength={254}
						/>
						<Field
							label="Teléfono"
							name="phone"
							placeholder="600 000 000"
							type="tel"
							autoComplete="tel"
						/>
					</fieldset>
					<fieldset className="space-y-6">
						<legend className="type-h3 mb-4">Dirección de envío</legend>
						<Field
							label="Dirección"
							name="addressLine1"
							placeholder="Calle y número"
							autoComplete="address-line1"
							maxLength={200}
						/>
						<Field
							label="Piso, puerta, etc. (opcional)"
							name="addressLine2"
							placeholder="Escalera, piso, puerta…"
							autoComplete="address-line2"
							required={false}
							maxLength={200}
						/>
						<div>
							<label
								htmlFor="postalCode"
								className={fieldLabelClassName}
							>
								Código postal
							</label>
							<input
								id="postalCode"
								className={underlineInputClassName}
								name="postalCode"
								placeholder="28001"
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
									className="type-body-sm text-destructive mt-2 block"
									role="status"
								>
									{postalError}
								</span>
							)}
						</div>
						<Field
							label="Localidad"
							name="city"
							placeholder="Tu localidad"
							autoComplete="address-level2"
							maxLength={100}
						/>
						<Field
							label="Provincia"
							name="province"
							placeholder="Tu provincia"
							autoComplete="address-level1"
							maxLength={100}
						/>
						<p className="type-body-sm text-muted-foreground">País: España</p>
					</fieldset>
					<div className="space-y-6">
						<Field
							label="Código de descuento (opcional)"
							name="discountCode"
							required={false}
							maxLength={100}
						/>
						<div className="space-y-3">
							<label className="flex cursor-pointer items-start gap-3">
								<input
									className={checkboxClassName}
									type="checkbox"
									checked={wantsDedication}
									onChange={(event) => setWantsOverride(event.target.checked)}
								/>
								<span className="type-body-sm text-muted-foreground">
									Añadir una dedicatoria escrita a mano (sin coste adicional).
								</span>
							</label>
							{wantsDedication && (
								<div className="space-y-4">
									<p className="type-body-sm text-muted-foreground">
										Al ser un producto personalizado, no admite devoluciones: el
										manuscrito se escribe a mano en la primera página de la
										Biblia.
									</p>
									<div className="mt-4">
										<label
											htmlFor="dedication"
											className={fieldLabelClassName}
										>
											Dedicatoria
										</label>
										<textarea
											id="dedication"
											name="dedication"
											className={`${underlineInputClassName} field-sizing-content resize-none py-2`}
											rows={2}
											required
											maxLength={DEDICATION_MAX_LENGTH}
											placeholder="Escribe aquí el mensaje que quieres que escribamos a mano"
											value={dedication}
											onChange={(event) =>
												setDedicationOverride(event.target.value)
											}
										/>
										<p className="type-body-sm text-muted-foreground text-right tabular-nums">
											{dedication.length}/{DEDICATION_MAX_LENGTH}
										</p>
									</div>
								</div>
							)}
						</div>
					</div>
					<div className="space-y-4">
						<label className="flex cursor-pointer items-start gap-3">
							<input
								className={checkboxClassName}
								name="adultConfirmed"
								type="checkbox"
								required
							/>
							<span className="type-body-sm text-muted-foreground">
								Confirmo que soy mayor de 18 años.
							</span>
						</label>
						<label className="flex cursor-pointer items-start gap-3">
							<input
								className={checkboxClassName}
								type="checkbox"
								required
							/>
							<span className="type-body-sm text-muted-foreground">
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
					<div className="border-border space-y-4 border-t pt-8">
						<div className="flex justify-between gap-4 text-sm">
							<span>Envío estimado</span>
							<span>
								{currentQuote ? formatPrice(currentQuote.cents) : "Pendiente"}
							</span>
						</div>
						<p className="type-body-sm">
							Entrega estimada: 2–3 días hábiles desde la compra, dependiendo
							del transportista.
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
						{error && (
							<p
								className="text-destructive text-sm"
								role="alert"
							>
								{error}
							</p>
						)}
						<button
							className="type-button bg-primary text-primary-foreground rounded-pill min-h-control w-full px-6 disabled:opacity-50"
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
					</div>
				</div>
			</form>
		</section>
	);
}
