import Image from "next/image";
import Link from "next/link";
import { RevealItem } from "@/components/motion/reveal-item";
import { formatPrice } from "@/lib/money";
import { getProductImage } from "@/lib/product-image";
import type { Product } from "@/lib/products";

export function FeaturedProduct({ product }: { product: Product }) {
	const image = getProductImage(product);
	return (
		<section
			aria-labelledby="featured-product-title"
			className="px-6 pt-24 md:px-8 md:pt-40"
		>
			<RevealItem className="mx-auto max-w-4xl">
				<Link
					href={`/products/${product.slug}`}
					className="group grid items-center gap-10 md:grid-cols-2 md:gap-20"
				>
					<div className="rounded-surface relative mx-auto aspect-3/4 w-full max-w-sm overflow-hidden md:max-w-none">
						{image ? (
							<Image
								src={image}
								alt={`Biblia ${product.name}`}
								fill
								sizes="(min-width: 768px) 420px, 100vw"
								className="object-cover transition-transform duration-700 ease-out group-hover:scale-[1.02]"
							/>
						) : (
							<div
								className="bg-muted absolute inset-0"
								aria-hidden="true"
							/>
						)}
					</div>
					<div className="text-center md:text-left">
						<h2
							id="featured-product-title"
							className="type-h2 uppercase md:text-5xl"
						>
							{product.name}
						</h2>
						<p className="type-body text-muted-foreground mt-5 text-pretty">
							{product.short_description}.
						</p>
						<p className="type-body-sm mt-6 tabular-nums">
							{formatPrice(product.price_cents)}
						</p>
						<span className="type-overline border-foreground mt-10 inline-block border-b pb-1 transition-opacity duration-300 group-hover:opacity-60">
							Descúbrela
						</span>
					</div>
				</Link>
			</RevealItem>
		</section>
	);
}
