"use client";

import { ArrowUpRightIcon, ShoppingBagIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCart } from "@/components/cart/cart-provider";

export function StandaloneHeader() {
	const isHome = usePathname() === "/";
	const { count, setIsOpen } = useCart();
	return (
		<header
			className={`${isHome ? "absolute inset-x-0 top-0 z-30" : "relative"} flex items-center justify-between px-5 py-8 md:px-12`}
		>
			<Link
				href="/"
				aria-label="MAAYAN - Ir al inicio"
				className="type-wordmark tracking-[0.25em]"
			>
				MAAYAN
			</Link>

			<div className="flex items-center gap-4">
				{!isHome && (
					<Link
						href="/"
						transitionTypes={["nav-back"]}
						className="type-overline group inline-flex items-center gap-2 opacity-70 transition-opacity duration-300 ease-in-out hover:opacity-100"
					>
						Volver
						<ArrowUpRightIcon
							className="size-5 transition-transform duration-300 ease-in-out group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
							strokeWidth={1.25}
						/>
					</Link>
				)}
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
			</div>
		</header>
	);
}
