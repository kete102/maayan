import type { Metadata } from "next";
import { Cormorant_Garamond, DM_Sans } from "next/font/google";
import "./globals.css";
import { SiteFooter } from "@/components/site-footer";
import { SiteShell } from "@/components/site-shell";
import { SiteAnalytics } from "@/components/site-analytics";
import { CartProvider } from "@/components/cart/cart-provider";
import { CartDrawer } from "@/components/cart/cart-drawer";
import { StandaloneHeader } from "@/components/standalone-header";
import { isStorefrontOpen } from "@/lib/storefront";
import { connection } from "next/server";
import { getAppEnv } from "@/config/env/server";

const cormorant = Cormorant_Garamond({
	variable: "--font-cormorant",
	subsets: ["latin"],
	weight: ["300", "400", "500"],
	style: ["normal", "italic"],
	display: "swap",
});
const dmSans = DM_Sans({
	variable: "--font-dm-sans",
	subsets: ["latin"],
	weight: ["400", "500", "600"],
	style: ["normal", "italic"],
	display: "swap",
});

export const metadata: Metadata = {
	title: "MAAYAN",
	description:
		"La belleza despierta algo en nosotros. Creemos que lo que vemos puede ser el comienzo de algo mucho más grande.",
	metadataBase: new URL("https://maayan.shop"),
	openGraph: {
		title: "MAAYAN",
		description:
			"La belleza despierta algo en nosotros. Creemos que lo que vemos puede ser el comienzo de algo mucho más grande.",
		images: ["/hero-poster.jpg"],
		locale: "es_ES",
		type: "website",
	},
};

export default async function RootLayout({
	children,
}: Readonly<{
	children: React.ReactNode;
}>) {
	await connection();
	const storefrontOpen = isStorefrontOpen();
	return (
		<html
			lang="es"
			className={`${cormorant.variable} ${dmSans.variable} bg-background`}
		>
			<body className="font-sans antialiased">
				<CartProvider>
					<SiteShell>
						<StandaloneHeader storefrontOpen={storefrontOpen} />
						{children}
						<SiteFooter />
					</SiteShell>
					<CartDrawer storefrontOpen={storefrontOpen} />
				</CartProvider>
				{getAppEnv().env === "production" && <SiteAnalytics />}
			</body>
		</html>
	);
}
