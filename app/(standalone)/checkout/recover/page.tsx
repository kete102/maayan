import type { Metadata } from "next";
import { EmailRecoveryForm } from "@/components/checkout/email-recovery-form";

export const metadata: Metadata = {
	title: "Recuperar compra",
	robots: { index: false, follow: false },
	referrer: "no-referrer",
};

export default function CheckoutEmailRecoveryPage() {
	return <EmailRecoveryForm />;
}
