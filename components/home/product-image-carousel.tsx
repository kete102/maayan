"use client";

import Image from "next/image";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";

type ProductImageCarouselProps = {
	images: string[];
	productName: string;
};

export function ProductImageCarousel({
	images,
	productName,
}: ProductImageCarouselProps) {
	const [selectedIndex, setSelectedIndex] = useState(0);
	if (images.length === 0) {
		return (
			<div className="border-border bg-card rounded-surface relative flex aspect-[3/4] items-center justify-center overflow-hidden border">
				<p className="text-muted-foreground text-sm">
					Imagen del producto pendiente
				</p>
			</div>
		);
	}

	const index = selectedIndex % images.length;
	const multipleImages = images.length > 1;
	return (
		<div
			role="region"
			aria-roledescription="carrusel"
			aria-label={`Fotografías de ${productName}`}
		>
			<div className="rounded-surface relative aspect-[3/4] overflow-hidden">
				<Image
					src={images[index]}
					alt={`${productName} — imagen ${index + 1} de ${images.length}`}
					fill
					sizes="(min-width: 768px) 50vw, 100vw"
					className="object-cover"
				/>
				{multipleImages && (
					<>
						<button
							type="button"
							aria-label="Imagen anterior"
							onClick={() =>
								setSelectedIndex(
									(current) => (current + images.length - 1) % images.length
								)
							}
							className="text-foreground absolute top-1/2 left-4 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 shadow-sm transition-colors hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2"
						>
							<ChevronLeft
								aria-hidden="true"
								size={20}
							/>
						</button>
						<button
							type="button"
							aria-label="Imagen siguiente"
							onClick={() =>
								setSelectedIndex((current) => (current + 1) % images.length)
							}
							className="text-foreground absolute top-1/2 right-4 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 shadow-sm transition-colors hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2"
						>
							<ChevronRight
								aria-hidden="true"
								size={20}
							/>
						</button>
					</>
				)}
			</div>
			{multipleImages && (
				<p
					className="text-muted-foreground mt-3 text-center text-sm"
					aria-live="polite"
					aria-atomic="true"
				>
					Imagen {index + 1} de {images.length}
				</p>
			)}
		</div>
	);
}
