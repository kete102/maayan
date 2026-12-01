import { AboutIntro } from "@/components/home/about-intro";
import { Hero } from "@/components/home/hero";
import { isStorefrontOpen } from "@/lib/storefront";
import { ViewTransition } from "react";
import { connection } from "next/server";

export default async function HomePage() {
	await connection();
	const storefrontOpen = isStorefrontOpen();
	return (
		<ViewTransition
			enter={{ "nav-forward": "nav-forward", default: "none" }}
			exit={{ "nav-forward": "nav-forward", default: "none" }}
			default="none"
		>
			<main className="flex-1">
				<Hero storefrontOpen={storefrontOpen} />
				<AboutIntro />
			</main>
		</ViewTransition>
	);
}
