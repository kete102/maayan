import {
	Body,
	Container,
	Head,
	Heading,
	Html,
	Img,
	Preview,
	Section,
	Text,
} from "@react-email/components";
import { formatPrice } from "@/lib/money";
import type {
	OrderNotificationKind,
	OrderNotificationSnapshot,
} from "@/schemas/order-notification";

type Props = { order: OrderNotificationSnapshot; kind: OrderNotificationKind };

export function OrderConfirmationEmail({ order, kind }: Props) {
	const customer = kind === "customer_confirmation";
	return (
		<Html lang="es">
			<Head />
			<Preview>
				{customer
					? "Hemos recibido tu pedido en MAAYAN."
					: "Hay un nuevo pedido confirmado en MAAYAN."}
			</Preview>
			<Body
				style={{
					backgroundColor: "#ede5dd",
					color: "#332f2b",
					fontFamily: "Georgia, serif",
					margin: 0,
					padding: "32px 16px",
				}}
			>
				<Container
					style={{
						maxWidth: 520,
						margin: "0 auto",
						padding: "32px 24px",
						backgroundColor: "#f8f4ef",
					}}
				>
					<Section style={{ textAlign: "center" }}>
						<Img
							src="https://maayan.shop/emblem.png"
							alt="MAAYAN"
							width="80"
							style={{ display: "block", margin: "0 auto 20px" }}
						/>
						<Text style={{ letterSpacing: "0.3em", fontSize: 18 }}>
							M A A Y A N
						</Text>
					</Section>
					<Heading style={{ fontSize: 28, fontWeight: 400, lineHeight: 1.2 }}>
						{customer ? "Gracias por tu pedido" : "Nuevo pedido confirmado"}
					</Heading>
					{customer ? (
						<Text>Hola, {order.customerName}:</Text>
					) : (
						<Text>Se ha confirmado una nueva compra.</Text>
					)}
					<Text>
						Referencia del pedido: <strong>{order.orderId}</strong>
					</Text>
					<Section
						style={{
							borderTop: "1px solid #d2c5b3",
							borderBottom: "1px solid #d2c5b3",
							padding: "12px 0",
						}}
					>
						{order.items.map((item, index) => (
							<Text key={index}>
								{item.name} · {item.quantity} ×{" "}
								{formatPrice(item.unitPriceCents)}
							</Text>
						))}
						<Text>Subtotal: {formatPrice(order.subtotalCents)}</Text>
						<Text>Descuento: −{formatPrice(order.discountCents)}</Text>
						<Text>Envío: {formatPrice(order.shippingCents)}</Text>
						<Text>
							<strong>Total: {formatPrice(order.totalCents)}</strong>
						</Text>
					</Section>
					<Heading
						as="h2"
						style={{ fontSize: 20, fontWeight: 400 }}
					>
						Dirección de envío
					</Heading>
					<Text>
						{order.customerName}
						<br />
						{order.address.line1}
						<br />
						{order.address.line2 && (
							<>
								{order.address.line2}
								<br />
							</>
						)}
						{order.address.postalCode} {order.address.city},{" "}
						{order.address.province}
						<br />
						España
					</Text>
					{order.dedication && (
						<>
							<Heading
								as="h2"
								style={{ fontSize: 20, fontWeight: 400 }}
							>
								{customer
									? "Tu dedicatoria manuscrita"
									: "Dedicatoria manuscrita"}
							</Heading>
							<Text style={{ whiteSpace: "pre-wrap", fontStyle: "italic" }}>
								{order.dedication}
							</Text>
						</>
					)}
					{!customer && (
						<Text>
							Contacto: {order.customerEmail} · {order.phone}
						</Text>
					)}
					{customer && (
						<Text>
							Prepararemos tu pedido con cuidado. Si necesitas ayuda, escríbenos
							a <a href="mailto:info@maayan.shop">info@maayan.shop</a>.
						</Text>
					)}
					<Text>M A A Y A N</Text>
				</Container>
			</Body>
		</Html>
	);
}
