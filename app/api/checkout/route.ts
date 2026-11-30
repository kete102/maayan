import { NextResponse } from "next/server";
import { getStripe } from "@/lib/stripe";

export const runtime = "nodejs";

export async function POST() {
	try {
		const stripe = getStripe();

		const session = await stripe.checkout.sessions.create({
			mode: "payment",
			payment_method_types: [""],

			line_items: [
				{
					price: process.env.STRIPE_PRICE_ID!,
					quantity: 1,
				},
			],

			shipping_address_collection: {
				allowed_countries: ["ES"],
			},

			shipping_options: [
				{
					shipping_rate: process.env.STRIPE_SHIPPING_RATE_ID!,
				},
			],

			success_url:
				`${process.env.APP_URL}/checkout/success` +
				`?session_id={CHECKOUT_SESSION_ID}`,

			cancel_url: `${process.env.APP_URL}/checkout/cancel`,

			expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
		});

		return NextResponse.json({
			url: session.url,
		});
	} catch (error) {
		console.error("Checkout error:", error);

		return NextResponse.json(
			{ error: "Unable to create checkout session" },
			{ status: 500 }
		);
	}
}
