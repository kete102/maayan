import type { Metadata } from "next";
import Link from "next/link";
import { ClearCheckoutAttempt } from "@/components/checkout/clear-checkout-attempt";

export const metadata: Metadata = {
	title: "Confirmación de compra",
	robots: { index: false, follow: false },
};

export default function CheckoutSuccessPage() {
	return (
		<section className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-6 px-6 py-24 text-center">
			<ClearCheckoutAttempt />
			<h1 className="font-serif text-4xl">Gracias por tu visita</h1>
			<p>
				Si has completado el pago, su confirmación puede tardar unos minutos.
				Para cualquier consulta, escríbenos a{" "}
				<a
					className="underline"
					href="mailto:info@maayan.shop"
				>
					info@maayan.shop
				</a>
				.
			</p>
			<Link
				className="underline"
				href="/"
			>
				Volver al inicio
			</Link>
		</section>
	);
}
