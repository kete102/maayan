import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
	title: "Compra interrumpida",
	robots: { index: false, follow: false },
};

export default function CheckoutCancelPage() {
	return (
		<section className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-6 px-6 py-24 text-center">
			<h1 className="font-serif text-4xl">Compra interrumpida</h1>
			<p>
				Has salido del proceso de pago. Si tienes alguna duda, escríbenos a{" "}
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
				href="/checkout"
			>
				Volver a la compra
			</Link>
			<Link
				className="underline"
				href="/"
			>
				Volver al inicio
			</Link>
		</section>
	);
}
