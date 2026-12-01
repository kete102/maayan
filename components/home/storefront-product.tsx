import { ProductImageCarousel } from "@/components/home/product-image-carousel";
import { ProductPurchase } from "@/components/home/product-purchase";
import { formatPrice } from "@/lib/money";
import { getProductImages } from "@/lib/product-image";
import type { Product } from "@/lib/products";

/** "Índice", "Glosario" → "Índice, glosario." */
function joinContents(contents: string[]): string {
	return (
		contents
			.map((item, index) =>
				index === 0 ? item : item.charAt(0).toLowerCase() + item.slice(1)
			)
			.join(", ") + "."
	);
}

export function StorefrontProduct({ product }: { product: Product | null }) {
	const images = product ? getProductImages(product) : [];
	const specs =
		product && Array.isArray(product.specs)
			? product.specs.filter(
					(entry): entry is { label: string; value: string } =>
						typeof entry === "object" &&
						entry !== null &&
						!Array.isArray(entry) &&
						typeof entry.label === "string" &&
						typeof entry.value === "string"
				)
			: [];
	const rows = product
		? [
				...specs,
				...(product.contents.length > 0
					? [{ label: "Contenido", value: joinContents(product.contents) }]
					: []),
			]
		: [];
	return (
		<>
			<section
				id={product?.slug}
				className="mx-auto grid max-w-6xl gap-10 px-6 py-24 md:grid-cols-2 md:items-start md:gap-16"
			>
				<ProductImageCarousel
					images={images}
					productName={product?.name ?? "Origen"}
				/>
				<div>
					<p className="type-overline text-muted-foreground">Primera edición</p>
					<h1 className="type-display mt-4 uppercase">
						{product?.name ?? "Origen"}
					</h1>
					{product ? (
						<>
							<p className="mt-6 font-serif text-2xl leading-snug text-pretty md:text-[1.75rem]">
								{product.short_description}
							</p>
							<div className="text-muted-foreground mt-5 space-y-1 text-pretty">
								{product.description
									.split(/(?<=\.)\s+/)
									.map((sentence, index) => (
										<p key={`${sentence}-${index}`}>{sentence}</p>
									))}
							</div>
							<p className="mt-8 font-serif text-4xl tabular-nums">
								{formatPrice(product.price_cents)}
							</p>
							{product.stock > 0 ? (
								<ProductPurchase product={product} />
							) : (
								<p
									className="mt-8"
									role="status"
								>
									No disponible en este momento.
								</p>
							)}
						</>
					) : (
						<p
							className="text-muted-foreground mt-6"
							role="status"
						>
							No podemos mostrar esta edición ahora mismo. Vuelve a intentarlo
							más tarde.
						</p>
					)}
				</div>
			</section>
			{product && (
				<section
					aria-labelledby="product-details"
					className="mx-auto max-w-6xl px-6 pb-24"
				>
					<div className="grid gap-12 pt-16 md:grid-cols-2 md:gap-16">
						<div>
							<p className="type-overline text-muted-foreground">
								Los detalles de {product.name.toUpperCase()}
							</p>
							<h2
								id="product-details"
								className="type-h2 mt-5"
							>
								Cuidada en cada detalle.
							</h2>
							<p className="type-body text-muted-foreground mt-6 max-w-md text-pretty">
								Cada Maayan está pensada para que la belleza también forme parte
								de la experiencia de abrir la Palabra. La hemos cuidado desde la
								elección de la tela hasta cada acabado, para crear una Biblia
								que quieras tener cerca, regalar y volver a abrir.
							</p>
						</div>
						{rows.length > 0 && (
							<dl className="border-border border-t md:border-t-0">
								{rows.map(({ label, value }, index) => (
									<div
										key={`${label}-${index}`}
										className="border-border grid gap-1 border-b py-4 text-sm sm:grid-cols-[8rem_1fr] sm:gap-6"
									>
										<dt className="text-muted-foreground">{label}</dt>
										<dd>{value}</dd>
									</div>
								))}
							</dl>
						)}
					</div>
				</section>
			)}
		</>
	);
}
