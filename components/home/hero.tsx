"use client";
import { ScrollCue } from "@/components/home/scroll-cue";
import { Countdown } from "@/components/home/countdown";
import { HeroVideo } from "@/components/home/hero-video";
import Link from "next/link";
import { ArrowRight, MailIcon } from "lucide-react";
import { motion } from "motion/react";
import { cn } from "@/lib/utils";

export function Hero({ storefrontOpen = false }: { storefrontOpen?: boolean }) {
	return (
		<section className="relative isolate flex min-h-dvh w-full flex-col items-center justify-center overflow-hidden">
			<HeroVideo />
			{/* Static fallback when the user prefers reduced motion. */}
			<div
				className="absolute inset-0 -z-20 hidden scale-105 bg-[url(/hero-poster.jpg)] bg-cover bg-center blur-[3px] motion-reduce:block"
				aria-hidden="true"
			/>
			{/*
			 * A soft blur (scaled up to hide the blurred edges) keeps the footage
			 * from competing with the text; a light veil warms it to parchment.
			 */}
			<div
				className="from-parchment/60 via-parchment/50 to-background absolute inset-0 -z-10 bg-linear-to-b via-80%"
				aria-hidden="true"
			/>

			<div className="flex w-full flex-col items-center px-4 py-24 text-center">
				<h1 className="pl-[0.32em] font-serif text-[clamp(2.75rem,10vw,8.5rem)] leading-none font-light tracking-[0.32em] text-black uppercase">
					{storefrontOpen ? "Origen" : "Maayan"}
				</h1>
				<p className="type-body text-foreground mx-auto mt-8 max-w-xl font-serif text-[1.375rem] leading-[1.45] font-medium text-pretty italic sm:text-[1.75rem] sm:leading-relaxed">
					Inspirada en la Creación, la reunión de las aguas, que llamó Mares
					(Génesis 1:8) y todo lo que hay en su interior.
				</p>
				{storefrontOpen ? (
					<p className="type-overline text-foreground mt-14 inline-flex items-center gap-3">
						<span
							className="bg-foreground size-2 animate-pulse rounded-full motion-reduce:animate-none"
							aria-hidden="true"
						/>
						Primera edición · Ya disponible
					</p>
				) : (
					<Countdown className="mt-14" />
				)}

				<div className="mt-16 flex flex-row items-center">
					<motion.div
						initial={{ opacity: 0, y: 4 }}
						animate={{ opacity: 1, y: 0 }}
						transition={{
							duration: 0.5,
							delay: 0.5,
							ease: "easeOut",
						}}
					>
						<Link
							href={storefrontOpen ? "/products/origen" : "/waitlist"}
							transitionTypes={storefrontOpen ? undefined : ["nav-forward"]}
							className={cn(
								"type-button border-ink group hover:bg-ink active:bg-ink relative inline-flex touch-manipulation items-center gap-3 overflow-hidden rounded-full border backdrop-blur-sm transition-[background-color,color,transform] duration-350 ease-in-out [-webkit-tap-highlight-color:transparent] hover:text-white active:scale-[0.98] active:text-white",
								"focus-visible:outline-ink focus-visible:outline-2 focus-visible:outline-offset-4",
								storefrontOpen ? "px-10 py-4 text-lg" : "px-8 py-3"
							)}
						>
							{!storefrontOpen && (
								<MailIcon
									strokeWidth={1.25}
									className="size-4"
								/>
							)}

							<span>
								{storefrontOpen
									? "Hazte con la tuya"
									: "Únete a la lista de espera"}
							</span>

							{!storefrontOpen && (
								<ArrowRight
									strokeWidth={1.5}
									className="size-5 transition-transform duration-300 ease-out group-hover:translate-x-1"
								/>
							)}
						</Link>
					</motion.div>
				</div>
			</div>

			<ScrollCue
				href="#about"
				label="Conócenos"
			/>
		</section>
	);
}
