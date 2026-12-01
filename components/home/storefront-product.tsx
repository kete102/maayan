import Image from "next/image";
import { AddToCartButton } from "@/components/cart/add-to-cart-button";
import { formatPrice } from "@/lib/money";
import { getProductImages } from "@/lib/product-image";
import type { Product } from "@/lib/products";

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
	return (
		<section
			id={product?.slug}
			className="mx-auto grid max-w-6xl gap-10 px-6 py-24 md:grid-cols-2 md:items-start md:gap-16"
		>
			<div className="grid gap-4">
				{images.length ? (
					images.map((image, index) => (
						<div
							key={`${image}-${index}`}
							className="border-border bg-card rounded-surface relative flex aspect-square items-center justify-center overflow-hidden border"
						>
							<Image
								src={image}
								alt={
									images.length > 1
										? `${product?.name} — ${index + 1}`
										: (product?.name ?? "")
								}
								fill
								sizes="(min-width: 768px) 50vw, 100vw"
								className="object-contain p-6"
							/>
						</div>
					))
				) : (
					<div className="border-border bg-card rounded-surface relative flex aspect-square items-center justify-center overflow-hidden border">
						<p className="text-muted-foreground text-sm">
							Imagen del producto pendiente
						</p>
					</div>
				)}
			</div>
			<div>
				<p className="type-overline text-muted-foreground">M A A Y A N</p>
				<h1 className="type-h2 mt-4">{product?.name ?? "Origen"}</h1>
				{product ? (
					<>
						<p className="text-muted-foreground mt-5 text-pretty">
							{product.short_description}
						</p>
						<p className="text-foreground mt-6 text-pretty">
							{product.description}
						</p>
						<p className="mt-8 text-2xl font-medium tabular-nums">
							{formatPrice(product.price_cents)}
						</p>
						<p className="text-muted-foreground mt-2 text-sm">
							El envío se calcula antes del pago. Máximo dos unidades por
							pedido.
						</p>
						{product.stock > 0 ? (
							<div className="mt-8">
								<AddToCartButton product={product}>
									Añadir al carrito
								</AddToCartButton>
							</div>
						) : (
							<p
								className="mt-8"
								role="status"
							>
								No disponible en este momento.
							</p>
						)}
						{product.features.length > 0 && (
							<section className="mt-10">
								<h2 className="type-h3">Características</h2>
								<ul className="text-muted-foreground mt-4 list-disc space-y-2 pl-5">
									{product.features.map((feature, index) => (
										<li key={`${feature}-${index}`}>{feature}</li>
									))}
								</ul>
							</section>
						)}
						{product.contents.length > 0 && (
							<section className="mt-10">
								<h2 className="type-h3">Contenido</h2>
								<ul className="text-muted-foreground mt-4 list-disc space-y-2 pl-5">
									{product.contents.map((item, index) => (
										<li key={`${item}-${index}`}>{item}</li>
									))}
								</ul>
							</section>
						)}
						{specs.length > 0 && (
							<section className="mt-10">
								<h2 className="type-h3">Especificaciones</h2>
								<dl className="mt-4">
									{specs.map(({ label, value }, index) => (
										<div
											key={`${label}-${index}`}
											className="border-border grid grid-cols-2 gap-4 border-b py-3"
										>
											<dt>{label}</dt>
											<dd className="text-muted-foreground">{value}</dd>
										</div>
									))}
								</dl>
							</section>
						)}
					</>
				) : (
					<p
						className="text-muted-foreground mt-6"
						role="status"
					>
						No podemos mostrar esta edición ahora mismo. Vuelve a intentarlo más
						tarde.
					</p>
				)}
			</div>
		</section>
	);
}
