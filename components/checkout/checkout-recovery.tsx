"use client";

import { useState } from "react";
import {
	CHECKOUT_ATTEMPT_STORAGE_KEY,
	getCheckoutRecovery,
	readCheckoutAttempt,
	withCheckoutLock,
	type ClientRecovery,
} from "@/lib/checkout-client";

export function CheckoutRecovery({
	attemptId,
	onCleared,
}: {
	attemptId: string;
	onCleared: () => void;
}) {
	const [result, setResult] = useState<ClientRecovery | null>(null);
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);

	async function check(clear = false) {
		if (busy) return;
		setBusy(true);
		setError("");
		try {
			const recovery = await withCheckoutLock(async () => {
				if (readCheckoutAttempt(localStorage)?.id !== attemptId)
					throw new Error(
						"La compra ha cambiado en otra pestaña. Actualiza la página."
					);
				const current = await getCheckoutRecovery(attemptId);
				if (clear) {
					if (
						current.state !== "paid" &&
						current.state !== "refunded" &&
						current.state !== "cancelled"
					)
						throw new Error(
							"Todavía no se puede iniciar otra compra. Contacta con info@maayan.shop."
						);
					localStorage.removeItem(CHECKOUT_ATTEMPT_STORAGE_KEY);
				}
				return current;
			});
			setResult(recovery);
			if (clear) onCleared();
		} catch (caught) {
			setError(
				caught instanceof Error && !(caught instanceof TypeError)
					? caught.message
					: "No se puede consultar la compra ahora. Inténtalo más tarde."
			);
		} finally {
			setBusy(false);
		}
	}

	return (
		<section
			className="border-border bg-card rounded-surface mb-8 space-y-3 border p-6"
			aria-label="Compra pendiente"
		>
			<h2 className="type-h3">Compra iniciada</h2>
			<p className="text-sm">
				Puedes consultar su estado o continuar el pago sin volver a introducir
				tus datos. Si no puede recuperarse, contacta con info@maayan.shop antes
				de crear otro pedido.
			</p>
			<button
				type="button"
				className="text-sm underline disabled:opacity-50"
				disabled={busy}
				onClick={() => check()}
			>
				{busy ? "Consultando…" : "Consultar mi compra"}
			</button>
			{result?.state === "open" && (
				<p>
					<a
						className="text-sm underline"
						href={result.checkoutUrl}
					>
						Continuar el pago en Stripe
					</a>
				</p>
			)}
			{result?.state === "paid" && (
				<p
					role="status"
					className="text-sm"
				>
					El pago de esta compra está confirmado.
				</p>
			)}
			{result?.state === "refunded" && (
				<p
					role="status"
					className="text-sm"
				>
					Esta compra figura como reembolsada.
				</p>
			)}
			{result?.state === "cancelled" && (
				<p
					role="status"
					className="text-sm"
				>
					La sesión de pago ha caducado y el pedido está cancelado.
				</p>
			)}
			{result?.state === "needs_review" && (
				<p
					role="status"
					className="text-sm"
				>
					No podemos confirmar el estado. Contacta con info@maayan.shop antes de
					crear otro pedido.
				</p>
			)}
			{(result?.state === "paid" ||
				result?.state === "refunded" ||
				result?.state === "cancelled") && (
				<button
					type="button"
					className="block text-sm underline disabled:opacity-50"
					disabled={busy}
					onClick={() => check(true)}
				>
					Empezar otra compra
				</button>
			)}
			{error && (
				<p
					role="alert"
					className="text-sm"
				>
					{error}
				</p>
			)}
		</section>
	);
}
