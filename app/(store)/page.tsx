import { AboutIntro } from "@/components/home/about-intro";
import { FeaturedProduct } from "@/components/home/featured-product";
import { Hero } from "@/components/home/hero";
import { isStorefrontOpen } from "@/lib/storefront";
import { getStorefrontProduct } from "@/lib/storefront-product";
import { ViewTransition } from "react";
import { connection } from "next/server";

export default async function HomePage() {
	await connection();
	const storefrontOpen = isStorefrontOpen();
	const product = storefrontOpen ? await getStorefrontProduct("origen") : null;
	return (
		<ViewTransition
			enter={{ "nav-forward": "nav-forward", default: "none" }}
			exit={{ "nav-forward": "nav-forward", default: "none" }}
			default="none"
		>
			<main className="flex-1">
				<Hero storefrontOpen={storefrontOpen} />
				{product && <FeaturedProduct product={product} />}
				<AboutIntro />
			</main>
		</ViewTransition>
	);
}
