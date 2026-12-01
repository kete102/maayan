import { describe, expect, it } from "vitest";
import { getProductImage, getProductImages } from "@/lib/product-image";

describe("product images", () => {
	it("does not show the known provisional product photo", () => {
		expect(
			getProductImage({ image_paths: ["/images/bible-navy-leather.png"] })
		).toBeNull();
	});
	it("uses a non-provisional product image when present", () => {
		expect(
			getProductImage({
				image_paths: ["/images/bible-navy-leather.png", "/images/origen.jpg"],
			})
		).toBe("/images/origen.jpg");
	});
	it("keeps both product images in their configured order", () => {
		const images = [
			"/Biblias blancas con detalles botánicos y cruz dorada.jpeg",
			"/Libro bordado blanco bajo cielo azul.png",
		];
		expect(getProductImages({ image_paths: images })).toEqual(images);
		expect(getProductImage({ image_paths: images })).toBe(images[0]);
	});
	it("serves the optimized photo wherever the replaced one is still listed", () => {
		const images = getProductImages({
			image_paths: [
				"/Biblias blancas con detalles botánicos y cruz dorada.png",
				"/Libro bordado blanco bajo cielo azul.png",
			],
		});
		expect(images).toEqual([
			"/Biblias blancas con detalles botánicos y cruz dorada.jpeg",
			"/Libro bordado blanco bajo cielo azul.png",
		]);
		expect(getProductImages({ image_paths: images })).toEqual(images);
	});
});
