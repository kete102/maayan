import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { StorefrontProduct } from "@/components/home/storefront-product";
import { isStorefrontOpen } from "@/lib/storefront";
import { getStorefrontProduct } from "@/lib/storefront-product";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	await connection();
	if (!isStorefrontOpen()) return {};
	const { slug } = await params;
	const product = await getStorefrontProduct(slug);
	return product
		? {
				title: `${product.name} — Maayan`,
				description: product.short_description,
			}
		: {};
}

export default async function ProductPage({ params }: Props) {
	await connection();
	if (!isStorefrontOpen()) notFound();
	const { slug } = await params;
	const product = await getStorefrontProduct(slug);
	if (!product) notFound();
	return <StorefrontProduct product={product} />;
}
