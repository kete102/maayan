"use client";

import { MenuIcon, XIcon } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

export type NavLink = { href: string; label: string };

const FOCUSABLE = "a[href], button:not([disabled])";

export function MobileMenu({ links }: { links: NavLink[] }) {
	const pathname = usePathname();
	const [open, setOpen] = useState(false);
	// The menu closes by itself when the route changes.
	const [lastPathname, setLastPathname] = useState(pathname);
	if (pathname !== lastPathname) {
		setLastPathname(pathname);
		setOpen(false);
	}
	const reduceMotion = useReducedMotion();
	const triggerRef = useRef<HTMLButtonElement>(null);
	const dialogRef = useRef<HTMLDivElement>(null);
	const closeRef = useRef<HTMLButtonElement>(null);

	// The dialog and its close button are hidden from the md breakpoint up.
	useEffect(() => {
		const desktop = window.matchMedia("(min-width: 48rem)");
		function onChange(event: MediaQueryListEvent) {
			if (event.matches) setOpen(false);
		}
		desktop.addEventListener("change", onChange);
		return () => desktop.removeEventListener("change", onChange);
	}, []);

	useEffect(() => {
		if (!open) return;
		const trigger = triggerRef.current;
		const previousOverflow = document.body.style.overflow;
		document.body.style.overflow = "hidden";
		closeRef.current?.focus();

		function onKeyDown(event: KeyboardEvent) {
			if (event.key === "Escape") {
				setOpen(false);
				return;
			}
			if (event.key !== "Tab" || !dialogRef.current) return;
			const items = Array.from(
				dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)
			);
			if (items.length === 0) return;
			const first = items[0];
			const last = items[items.length - 1];
			if (event.shiftKey && document.activeElement === first) {
				event.preventDefault();
				last.focus();
			} else if (!event.shiftKey && document.activeElement === last) {
				event.preventDefault();
				first.focus();
			}
		}
		document.addEventListener("keydown", onKeyDown);
		return () => {
			document.removeEventListener("keydown", onKeyDown);
			document.body.style.overflow = previousOverflow;
			trigger?.focus();
		};
	}, [open]);

	return (
		<>
			<button
				ref={triggerRef}
				type="button"
				className="size-touch-target grid cursor-pointer place-items-center md:hidden"
				onClick={() => setOpen(true)}
				aria-label="Abrir menú"
				aria-expanded={open}
				aria-haspopup="dialog"
			>
				<MenuIcon
					className="size-5"
					strokeWidth={1.5}
					aria-hidden="true"
				/>
			</button>
			<AnimatePresence>
				{open && (
					<motion.div
						ref={dialogRef}
						role="dialog"
						aria-modal="true"
						aria-label="Menú principal"
						className="bg-background fixed inset-0 z-50 flex flex-col px-5 py-8 md:hidden"
						initial={reduceMotion ? false : { opacity: 0 }}
						animate={{ opacity: 1 }}
						exit={reduceMotion ? undefined : { opacity: 0 }}
						transition={{ duration: 0.3, ease: "easeOut" }}
					>
						<div className="flex items-center justify-between">
							<Link
								href="/"
								aria-label="MAAYAN - Ir al inicio"
								className="type-wordmark tracking-[0.25em]"
								onClick={() => setOpen(false)}
							>
								MAAYAN
							</Link>
							<button
								ref={closeRef}
								type="button"
								className="size-touch-target grid cursor-pointer place-items-center"
								onClick={() => setOpen(false)}
								aria-label="Cerrar menú"
							>
								<XIcon
									className="size-5"
									strokeWidth={1.5}
									aria-hidden="true"
								/>
							</button>
						</div>
						<nav
							aria-label="Principal"
							className="flex flex-1 flex-col items-center justify-center gap-10 pb-16"
						>
							{links.map((link, index) => (
								<motion.div
									key={link.href}
									initial={reduceMotion ? false : { opacity: 0, y: 12 }}
									animate={{ opacity: 1, y: 0 }}
									transition={{
										duration: 0.5,
										delay: 0.1 + index * 0.08,
										ease: "easeOut",
									}}
								>
									<Link
										href={link.href}
										aria-current={
											pathname.startsWith(link.href) ? "page" : undefined
										}
										className="type-h2 md:text-5xl"
										onClick={() => setOpen(false)}
									>
										{link.label}
									</Link>
								</motion.div>
							))}
						</nav>
					</motion.div>
				)}
			</AnimatePresence>
		</>
	);
}
