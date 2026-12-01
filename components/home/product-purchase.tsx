"use client";

import { ArrowRightIcon, MinusIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { useCart } from "@/components/cart/cart-provider";
import { Button } from "@/components/ui/button";
import { CHECKOUT_CONFIG } from "@/consts/checkout";
import type { Product } from "@/lib/products";

const LOW_STOCK_THRESHOLD = 5;

export function ProductPurchase({ product }: { product: Product }) {
	const { addItem, hydrated } = useCart();
	const maxQuantity = Math.min(product.stock, CHECKOUT_CONFIG.maxQuantity);
	const [quantity, setQuantity] = useState(1);
	const [dedication, setDedication] = useState("");

	return (
		<form
			className="mt-10"
			onSubmit={(event) => {
				event.preventDefault();
				addItem(product, quantity, dedication);
			}}
		>
			<div className="border-border rounded-control flex items-center gap-3 border px-5 py-4 text-sm">
				<span
					className="text-accent"
					aria-hidden="true"
				>
					✓
				</span>
				{product.name.toUpperCase()} · Edición limitada
			</div>

			<div className="border-border mt-10 border-t pt-10">
				<h2 className="type-h3">Dedica tu Maayan.</h2>
				<p className="text-muted-foreground mt-3 text-sm">
					Haz que este regalo sea aún más especial.
				</p>
				<label
					htmlFor="product-dedication"
					className="mt-6 block text-sm"
				>
					Puedes añadir una pequeña dedicatoria que escribiremos a mano y
					colocaremos en el interior de la Biblia.
				</label>
				<textarea
					id="product-dedication"
					className="border-border rounded-control placeholder:text-muted-foreground/60 focus:border-foreground mt-3 w-full resize-none border bg-transparent px-4 py-3 text-sm transition-colors duration-300 outline-none"
					rows={2}
					maxLength={CHECKOUT_CONFIG.maxDedicationLength}
					value={dedication}
					onChange={(event) => setDedication(event.target.value)}
					aria-describedby="product-dedication-help"
				/>
				<div
					id="product-dedication-help"
					className="mt-2 space-y-2"
				>
					<p className="text-muted-foreground flex justify-between gap-4 text-xs">
						<span>
							Escribe exactamente lo que quieras que aparezca. Nosotros nos
							encargamos de prepararla con cariño. Si quieres, puedes incluir el
							nombre de la persona a quien va dirigida y el de quien la regala.
						</span>
						<span className="shrink-0 tabular-nums">
							{dedication.length}/{CHECKOUT_CONFIG.maxDedicationLength}
						</span>
					</p>
				</div>
			</div>

			<div className="mt-10">
				<p className="text-sm">Cantidad</p>
				<div
					className="border-border rounded-pill mt-3 inline-flex items-center overflow-hidden border"
					role="group"
					aria-label="Cantidad"
				>
					<button
						type="button"
						aria-label="Disminuir cantidad"
						disabled={quantity <= 1}
						onClick={() => setQuantity((value) => Math.max(1, value - 1))}
						className="hover:bg-secondary active:bg-secondary grid size-11 place-items-center transition-colors disabled:opacity-40 disabled:hover:bg-transparent"
					>
						<MinusIcon className="size-3.5" />
					</button>
					<span
						className="w-10 text-center text-sm tabular-nums"
						aria-live="polite"
					>
						{quantity}
					</span>
					<button
						type="button"
						aria-label="Aumentar cantidad"
						disabled={quantity >= maxQuantity}
						onClick={() =>
							setQuantity((value) => Math.min(maxQuantity, value + 1))
						}
						className="hover:bg-secondary active:bg-secondary grid size-11 place-items-center transition-colors disabled:opacity-40 disabled:hover:bg-transparent"
					>
						<PlusIcon className="size-3.5" />
					</button>
				</div>
			</div>

			<Button
				type="submit"
				variant="solid"
				size="hero"
				className="group mt-8 w-full gap-3"
				disabled={!hydrated}
			>
				Añadir mi Maayan
				<ArrowRightIcon
					className="size-[18px] transition-transform duration-300 ease-out group-hover/button:translate-x-1"
					strokeWidth={1.5}
					aria-hidden="true"
				/>
			</Button>
			<p className="text-muted-foreground mt-4 text-xs">
				Los gastos de envío se calcularán al finalizar tu compra. Máximo dos
				unidades por pedido.
				{product.stock <= LOW_STOCK_THRESHOLD &&
					(product.stock === 1
						? " Queda 1 unidad."
						: ` Quedan ${product.stock} unidades.`)}
			</p>
		</form>
	);
}
