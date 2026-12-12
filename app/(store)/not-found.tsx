import { Button } from "@/components/ui/button";
import Link from "next/link";

export default function NotFound() {
	return (
		<main className="flex flex-1 items-center justify-center px-5 py-24 md:px-8 md:py-32">
			<section
				aria-labelledby="not-found-title"
				className="mx-auto w-full max-w-2xl text-center"
			>
				<p className="type-display text-muted-foreground/30 leading-none">
					404
				</p>
				<p className="type-overline text-accent mt-7">Página no encontrada</p>
				<h1
					id="not-found-title"
					className="type-h2 text-foreground mt-3 text-balance"
				>
					No encontramos esta página.
				</h1>
				<p className="text-muted-foreground mx-auto mt-4 max-w-lg leading-relaxed text-pretty">
					Puede que la dirección haya cambiado o que el enlace ya no esté
					disponible. Puedes explorar nuestras Biblias o volver al inicio.
				</p>
				<nav
					aria-label="Opciones de navegación"
					className="mt-8 flex flex-col justify-center gap-3 sm:flex-row"
				>
					<Button
						render={<Link href="/products/origen" />}
						variant="solid"
						size="hero"
					>
						Explorar las Biblias
					</Button>
					<Button
						render={<Link href="/" />}
						variant="outline"
						size="hero"
					>
						Volver al inicio
					</Button>
				</nav>
			</section>
		</main>
	);
}
