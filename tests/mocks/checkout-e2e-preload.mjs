/* Loaded only into the isolated test server. No real Sendcloud or Redis calls. */
import process from "node:process";

if (
	process.env.MAAYAN_CHECKOUT_E2E !== "1" ||
	!/^sk_test_/.test(process.env.STRIPE_SECRET_KEY ?? "") ||
	!/^http:\/\/(localhost|127\.0\.0\.1):54321\/?$/.test(
		process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""
	)
) {
	throw new Error("Unsafe checkout E2E configuration");
}

const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
	const url = new URL(
		typeof input === "string"
			? input
			: input instanceof URL
				? input.href
				: input.url
	);
	if (url.origin === "https://mock-upstash.invalid") {
		if (url.pathname === "/pipeline") {
			const commands = JSON.parse(String(init.body));
			return Response.json(commands.map(() => ({ result: [99, 100] })));
		}
		return Response.json({ result: [99, 100] });
	}
	if (
		url.origin === "https://panel.sendcloud.sc" &&
		url.pathname === "/api/v3/shipping-options"
	) {
		const payload = JSON.parse(String(init.body));
		if (!Array.isArray(payload.parcels) || payload.parcels.length !== 1) {
			throw new Error("Unexpected fake shipping request");
		}
		return Response.json({
			data: [
				{
					code: "correos:standard",
					name: "Test shipping",
					quote_source: null,
					quote_error: null,
					quotes: [
						{
							price: {
								total: { value: "4.54", currency: "EUR" },
								breakdown: [],
							},
							lead_time: 48,
							estimated_surcharges: [],
						},
					],
				},
			],
		});
	}
	// Other Sendcloud requests must never escape the test fixture.
	if (url.hostname === "panel.sendcloud.sc")
		throw new Error("Unexpected Sendcloud request");
	return realFetch(input, init);
};
