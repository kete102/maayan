import Link from "next/link";
import { connection } from "next/server";
import { WaitlistFormPage } from "@/components/waitlist/waitlist-form-page";
import { isStorefrontOpen } from "@/lib/storefront";

export default async function WaitlistPage() {
	await connection();
	if (isStorefrontOpen()) {
		return (
			<section className="mx-auto flex max-w-2xl flex-1 flex-col items-center justify-center gap-6 px-6 py-24 text-center">
				<h1 className="type-h2">La lista de espera ha cerrado</h1>
				<p>
					Gracias por acompañarnos en el comienzo. Puedes descubrir la edición
					Origen en nuestra tienda.
				</p>
				<Link
					href="/products/origen"
					className="underline"
				>
					Descubrir Origen
				</Link>
			</section>
		);
	}
	return <WaitlistFormPage />;
}
