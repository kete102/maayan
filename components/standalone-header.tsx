"use client";

import { ShoppingBagIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCart } from "@/components/cart/cart-provider";
import { MobileMenu, type NavLink } from "@/components/mobile-menu";

const NAV_LINKS: NavLink[] = [
	{ href: "/products/origen", label: "Biblias" },
	{ href: "/about", label: "Conócenos" },
];

const navLinkClassName =
	"type-overline relative py-1 after:absolute after:inset-x-0 after:-bottom-0.5 " +
	"after:h-px after:origin-center after:scale-x-0 after:bg-current " +
	"after:transition-transform after:duration-300 after:ease-out " +
	"hover:after:scale-x-100 focus-visible:after:scale-x-100 " +
	"motion-reduce:after:transition-none";

export function StandaloneHeader({
	storefrontOpen = false,
}: {
	storefrontOpen?: boolean;
}) {
	const isHome = usePathname() === "/";
	const { count, setIsOpen } = useCart();
	return (
		<header
			className={`${isHome ? "absolute inset-x-0 top-0 z-30" : "relative"} grid grid-cols-[1fr_auto] items-center px-5 py-8 md:grid-cols-[1fr_auto_1fr] md:px-12`}
		>
			<Link
				href="/"
				aria-label="MAAYAN - Ir al inicio"
				className="type-wordmark justify-self-start tracking-[0.25em]"
			>
				MAAYAN
			</Link>

			{storefrontOpen && (
				<nav
					aria-label="Principal"
					className="col-start-2 hidden items-center gap-10 md:flex"
				>
					{NAV_LINKS.map((link) => (
						<Link
							key={link.href}
							href={link.href}
							className={navLinkClassName}
						>
							{link.label}
						</Link>
					))}
				</nav>
			)}

			<div className="col-start-2 flex items-center gap-1 justify-self-end md:col-start-3 md:gap-4">
				<button
					type="button"
					className="size-touch-target relative grid cursor-pointer place-items-center"
					onClick={() => setIsOpen(true)}
					aria-label={`Abrir carrito${count > 0 ? `, ${count} artículos` : ""}`}
				>
					<ShoppingBagIcon
						className="size-5"
						aria-hidden="true"
					/>
					{count > 0 && (
						<span className="bg-foreground text-primary-foreground absolute top-1 right-0.5 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs leading-none">
							{count}
						</span>
					)}
				</button>
				{storefrontOpen && <MobileMenu links={NAV_LINKS} />}
			</div>
		</header>
	);
}
