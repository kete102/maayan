import type { Metadata } from "next";
import { CheckoutForm } from "@/components/checkout/checkout-form";
import { CartProvider } from "@/components/cart/cart-provider";

export const metadata: Metadata = {
	title: "Finalizar compra",
	robots: { index: false, follow: false },
};

export default function CheckoutPage() {
	return (
		<CartProvider>
			<CheckoutForm />
		</CartProvider>
	);
}
