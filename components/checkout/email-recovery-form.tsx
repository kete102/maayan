"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
	migrateCheckoutAttempt,
	saveCheckoutAttempt,
	withCheckoutLock,
} from "@/lib/checkout-client";

export function EmailRecoveryForm() {
	const router = useRouter();
	const [token, setToken] = useState<string | null>(null);
	const [ready, setReady] = useState(false);
	const [message, setMessage] = useState("");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);

	useEffect(() => {
		const fragment = new URLSearchParams(window.location.hash.slice(1));
		const value = fragment.get("token");
		// Keep the bearer token out of subsequent navigation and referrers.
		window.history.replaceState(
			window.history.state,
			"",
			window.location.pathname + window.location.search
		);
		if (value && /^[A-Za-z0-9_-]{43}$/.test(value)) setToken(value);
		else if (value) setError("El enlace no es válido. Solicita uno nuevo.");
		setReady(true);
	}, []);

	async function requestLink(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (busy) return;
		const email = String(
			new FormData(event.currentTarget).get("email") ?? ""
		).trim();
		setBusy(true);
		setError("");
		setMessage("");
		try {
			const response = await fetch("/api/checkout/recovery-email", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ email }),
			});
			if (!response.ok)
				throw new Error(
					"No se puede solicitar la recuperación ahora. Inténtalo más tarde."
				);
			setMessage(
				"Si has solicitado la recuperación, revisa tu correo. El mensaje puede tardar unos minutos."
			);
		} catch {
			setError(
				"No se puede solicitar la recuperación ahora. Inténtalo más tarde."
			);
		} finally {
			setBusy(false);
		}
	}

	async function confirmLink() {
		if (busy || !token) return;
		setBusy(true);
		setError("");
		try {
			await withCheckoutLock(async () => {
				if (migrateCheckoutAttempt(localStorage, sessionStorage))
					throw new Error(
						"Ya hay una compra guardada en este navegador. Consúltala antes de recuperar otra."
					);
				const initialized = await fetch("/api/checkout/initialize", {
					method: "POST",
				});
				if (!initialized.ok)
					throw new Error(
						"No se puede verificar este navegador. Inténtalo más tarde."
					);
				const response = await fetch("/api/checkout/recovery-email/redeem", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ token }),
				});
				const result: unknown = await response.json();
				if (
					!response.ok ||
					typeof result !== "object" ||
					result === null ||
					!("checkoutAttemptId" in result) ||
					typeof result.checkoutAttemptId !== "string" ||
					!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
						result.checkoutAttemptId
					)
				)
					throw new Error(
						"El enlace no está disponible. Si ha caducado o ya se ha utilizado, solicita uno nuevo."
					);
				saveCheckoutAttempt(localStorage, {
					id: result.checkoutAttemptId,
					fingerprint: null,
				});
			});
			router.push("/checkout");
		} catch (caught) {
			setError(
				caught instanceof Error && !(caught instanceof TypeError)
					? caught.message
					: "No se puede recuperar la compra ahora. Solicita otro enlace si es necesario."
			);
		} finally {
			setBusy(false);
		}
	}

	return (
		<section className="mx-auto w-full max-w-2xl space-y-6 px-6 py-16">
			<h1 className="type-h2">Recuperar una compra</h1>
			{!ready ? (
				<p role="status">Cargando…</p>
			) : token ? (
				<>
					<p>
						Confirma que quieres recuperar esta compra en este navegador. El
						enlace solo puede utilizarse una vez.
					</p>
					<button
						type="button"
						className="type-button bg-primary text-primary-foreground rounded-pill px-8 py-4 disabled:opacity-50"
						disabled={busy}
						onClick={confirmLink}
					>
						{busy ? "Verificando…" : "Confirmar recuperación"}
					</button>
				</>
			) : (
				<>
					<p>
						Introduce el correo que usaste al hacer la compra. No necesitas
						crear una cuenta.
					</p>
					<form
						onSubmit={requestLink}
						className="space-y-4"
					>
						<label className="block space-y-2 text-sm">
							<span>Correo electrónico</span>
							<input
								className="border-border rounded-control w-full border bg-transparent px-4 py-3"
								type="email"
								name="email"
								autoComplete="email"
								maxLength={254}
								required
							/>
						</label>
						<button
							className="type-button bg-primary text-primary-foreground rounded-pill px-8 py-4 disabled:opacity-50"
							disabled={busy}
							type="submit"
						>
							{busy ? "Enviando…" : "Solicitar enlace"}
						</button>
					</form>
				</>
			)}
			{message && <p role="status">{message}</p>}
			{error && <p role="alert">{error}</p>}
			<Link
				href="/checkout"
				className="block text-sm underline"
			>
				Volver a la compra
			</Link>
		</section>
	);
}
