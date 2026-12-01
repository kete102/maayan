import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { createServer as createTcpServer } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getStripe } from "@/lib/stripe";
import { createStripeCheckoutSession } from "@/services/stripe-checkout";
import type { CheckoutOrder } from "@/schemas/checkout";

const enabled = process.env.RUN_REAL_STRIPE_WEBHOOK_TEST === "1";
const dbUrl = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const fixtureProduct = randomUUID();
const fixtureRun = randomUUID();
const expiryProduct = randomUUID();
let fixtureOrder = "";
let expiryOrder = "";
let fixtureEvent = "";
const fixtureEvents = new Set<string>();
let fixtureProductCreated = false;
let expiryProductCreated = false;
let cleanupSafe = false;
let triggerStarted = false;
let next: ChildProcess | undefined;
let listener: ChildProcess | undefined;
let proxy: Server | undefined;
let nextPort = 0;
let eventBody = "";
let eventSignature = "";
let eventResolve: ((status: number) => void) | undefined;

function db(sql: string) {
	return execFileSync(
		"psql",
		[dbUrl, "-XAtq", "-v", "ON_ERROR_STOP=1", "-c", sql],
		{ encoding: "utf8" }
	).trim();
}
function readyOutput(
	child: ChildProcess,
	pattern: RegExp,
	label: string
): Promise<RegExpMatchArray> {
	return new Promise((resolve, reject) => {
		let output = "";
		const timer = setTimeout(
			() => reject(new Error(`${label} did not start`)),
			20000
		);
		const read = (chunk: Buffer) => {
			output += chunk.toString();
			const match = output.match(pattern);
			if (match) {
				clearTimeout(timer);
				resolve(match);
			}
		};
		child.stdout?.on("data", read);
		child.stderr?.on("data", read);
		child.once("exit", (code) => {
			clearTimeout(timer);
			reject(new Error(`${label} exited (${code})`));
		});
		child.once("error", reject);
	});
}
async function unusedPort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const server = createTcpServer();
		server.once("error", reject);
		server.listen(0, "127.0.0.1", () => {
			const address = server.address();
			if (!address || typeof address === "string")
				return reject(new Error("No local port"));
			server.close(() => resolve(address.port));
		});
	});
}
async function stop(child?: ChildProcess) {
	if (!child || child.exitCode !== null || child.signalCode !== null) return;
	await new Promise<void>((resolve) => {
		child.once("exit", () => resolve());
		child.kill("SIGTERM");
	});
}
async function runTrigger(orderId: string) {
	const key = process.env.STRIPE_SECRET_KEY ?? "";
	const child = spawn(
		"./node_modules/.bin/stripe",
		[
			"trigger",
			"checkout.session.completed",
			"--override",
			"price:unit_amount=1886",
			"--override",
			"price:currency=eur",
			"--add",
			`checkout_session:client_reference_id=${orderId}`,
			"--add",
			`checkout_session:metadata[order_id]=${orderId}`,
			"--add",
			`checkout_session:payment_intent_data[metadata][order_id]=${orderId}`,
			"--override",
			"payment_page_confirm:expected_amount=3772",
			"--override",
			"payment_method:billing_details[email]=checkout-e2e@example.test",
		],
		{
			env: { ...process.env, STRIPE_API_KEY: key },
			stdio: ["ignore", "pipe", "pipe"],
		}
	);
	// Consume output without logging account data or credentials.
	child.stdout?.resume();
	child.stderr?.resume();
	await new Promise<void>((resolve, reject) => {
		const timer = setTimeout(() => {
			child.kill("SIGTERM");
			reject(new Error("Stripe test trigger timed out"));
		}, 30000);
		child.once("error", (error) => {
			clearTimeout(timer);
			reject(error);
		});
		child.once("exit", (code) => {
			clearTimeout(timer);
			if (code === 0) resolve();
			else reject(new Error("Stripe test trigger failed"));
		});
	});
}

describe.skipIf(!enabled)("Stripe test-mode webhook processing", () => {
	beforeAll(async () => {
		if (!/^sk_test_/.test(process.env.STRIPE_SECRET_KEY ?? ""))
			throw new Error("An explicit Stripe test key is required");
		if (
			!/^http:\/\/(localhost|127\.0\.0\.1):54321\/?$/.test(
				process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""
			)
		)
			throw new Error("Local Supabase is required");
		const endpoints = await getStripe().webhookEndpoints.list({ limit: 100 });
		if (
			endpoints.has_more ||
			endpoints.data.some(
				(endpoint) =>
					endpoint.status === "enabled" &&
					!endpoint.livemode &&
					(endpoint.enabled_events.includes("*") ||
						endpoint.enabled_events.some((event) =>
							event.startsWith("checkout.session.")
						))
			)
		)
			throw new Error(
				"Enabled test checkout webhooks must be reviewed before creating Stripe fixtures"
			);
		db(
			`INSERT INTO public.products (id, slug, name, short_description, description, price_cents, stock, active) VALUES ('${fixtureProduct}', 'stripe-webhook-${fixtureRun}', 'Test Bible', 'Test', 'Test', 3300, 1, true);`
		);
		fixtureProductCreated = true;
		fixtureOrder = db(
			`SELECT public.create_checkout_order('${fixtureProduct}'::uuid, 1, encode(sha256(convert_to('${fixtureRun}', 'UTF8')), 'hex'), 472, NULL)->>'order_id';`
		);
		if (!/^[0-9a-f-]{36}$/.test(fixtureOrder))
			throw new Error("Could not create fixture order");
		db(
			`UPDATE public.orders SET customer_email = 'checkout-e2e@example.test', shipping_name = 'Test Customer', shipping_phone = '+34600000000', shipping_address_line1 = 'Test 1', shipping_city = 'Madrid', shipping_region = 'Madrid', shipping_postal_code = '28001' WHERE id = '${fixtureOrder}'::uuid;`
		);
		nextPort = await unusedPort();
		proxy = createServer((request, response) => {
			const chunks: Buffer[] = [];
			request.on("data", (chunk: Buffer) => chunks.push(chunk));
			request.on("end", () => {
				void (async () => {
					const body = Buffer.concat(chunks).toString("utf8");
					let event: {
						id?: string;
						type?: string;
						livemode?: boolean;
						data?: { object?: { client_reference_id?: string } };
					};
					try {
						event = JSON.parse(body);
					} catch {
						response.writeHead(400).end();
						return;
					}
					const eventOrder = event.data?.object?.client_reference_id;
					const matchesFixture =
						(event.type === "checkout.session.completed" &&
							eventOrder === fixtureOrder) ||
						(event.type === "checkout.session.expired" &&
							expiryOrder !== "" &&
							eventOrder === expiryOrder);
					if (
						event.livemode !== false ||
						!matchesFixture ||
						!/^evt_[A-Za-z0-9]+$/.test(event.id ?? "")
					) {
						response.writeHead(204).end();
						return;
					}
					const signature = request.headers["stripe-signature"];
					if (typeof signature !== "string") {
						response.writeHead(400).end();
						return;
					}
					fixtureEvent = event.id!;
					fixtureEvents.add(fixtureEvent);
					eventBody = body;
					eventSignature = signature;
					try {
						const forwarded = await fetch(
							`http://127.0.0.1:${nextPort}/api/webhook/stripe`,
							{
								method: "POST",
								headers: {
									"stripe-signature": signature,
									"content-type": "application/json",
								},
								body,
							}
						);
						response.writeHead(forwarded.status).end();
						eventResolve?.(forwarded.status);
					} catch {
						response.writeHead(503).end();
						eventResolve?.(503);
					}
				})();
			});
		});
		await new Promise<void>((resolve, reject) => {
			proxy!.once("error", reject);
			proxy!.listen(0, "127.0.0.1", resolve);
		});
		const address = proxy.address();
		if (!address || typeof address === "string")
			throw new Error("No local proxy port");
		listener = spawn(
			"./node_modules/.bin/stripe",
			[
				"listen",
				"--skip-update",
				"--color",
				"off",
				"--events",
				"checkout.session.completed,checkout.session.expired",
				"--forward-to",
				`http://127.0.0.1:${address.port}/webhook`,
			],
			{
				env: { ...process.env, STRIPE_API_KEY: process.env.STRIPE_SECRET_KEY },
				stdio: ["ignore", "pipe", "pipe"],
			}
		);
		const [, webhookSecret] = await readyOutput(
			listener,
			/(whsec_[A-Za-z0-9]+)/,
			"Stripe test listener"
		);
		next = spawn(
			process.execPath,
			[
				"node_modules/next/dist/bin/next",
				"start",
				"-H",
				"127.0.0.1",
				"-p",
				String(nextPort),
			],
			{
				env: {
					...process.env,
					APP_URL: `http://127.0.0.1:${nextPort}`,
					STRIPE_WEBHOOK_SECRET: webhookSecret,
					CHECKOUT_ENABLED: "false",
					CHECKOUT_RECOVERY_EMAIL_ENABLED: "false",
					RESEND_API_KEY: "",
				},
				stdio: ["ignore", "pipe", "pipe"],
			}
		);
		await readyOutput(next, /Ready in/, "Next server");
	}, 45000);

	afterAll(async () => {
		await Promise.all([stop(listener), stop(next)]);
		if (proxy)
			await new Promise<void>((resolve) => proxy!.close(() => resolve()));
		if (!fixtureProductCreated) return;
		if (!cleanupSafe && !triggerStarted) {
			const state = fixtureOrder
				? db(
						`SELECT count(*) FROM public.orders WHERE id = '${fixtureOrder}'::uuid AND status = 'pending_payment' AND stripe_checkout_session_id IS NULL;`
					)
				: "0";
			const items = db(
				`SELECT count(*) FROM public.order_items WHERE product_id = '${fixtureProduct}'::uuid;`
			);
			if (
				(!fixtureOrder && items === "0") ||
				(fixtureOrder && state === "1" && items === "1")
			) {
				db(
					`BEGIN; ${fixtureOrder ? `DELETE FROM public.orders WHERE id = '${fixtureOrder}'::uuid;` : ""} DELETE FROM public.products WHERE id = '${fixtureProduct}'::uuid; COMMIT;`
				);
				return;
			}
		}
		if (!cleanupSafe) {
			console.warn(
				`Preserved local Stripe test fixtures: products ${fixtureProduct}${expiryProductCreated ? `, ${expiryProduct}` : ""}; orders ${fixtureOrder || "not created"}${expiryOrder ? `, ${expiryOrder}` : ""}. Investigate their Stripe state before removal.`
			);
			return;
		}
		const expected = db(
			`SELECT count(*) FROM public.order_items WHERE product_id = '${fixtureProduct}'::uuid;`
		);
		const expiryExpected = db(
			`SELECT count(*) FROM public.order_items WHERE product_id = '${expiryProduct}'::uuid;`
		);
		if (expected !== "1" || expiryExpected !== "1" || fixtureEvents.size !== 2)
			throw new Error(
				`Unexpected fixture state; preserve products ${fixtureProduct}, ${expiryProduct}`
			);
		const events = [...fixtureEvents].map((id) => `'${id}'`).join(",");
		db(
			`BEGIN; DELETE FROM public.stripe_events WHERE id IN (${events}); DELETE FROM public.orders WHERE id IN ('${fixtureOrder}'::uuid, '${expiryOrder}'::uuid); DELETE FROM public.products WHERE id IN ('${fixtureProduct}'::uuid, '${expiryProduct}'::uuid); COMMIT;`
		);
	}, 30000);

	it("processes authentic paid and expired test events without duplicate transitions", async () => {
		expect(
			db(
				`SELECT stripe_checkout_session_id IS NULL FROM public.orders WHERE id = '${fixtureOrder}'::uuid;`
			)
		).toBe("t");
		let timer: ReturnType<typeof setTimeout>;
		const received = new Promise<number>((resolve, reject) => {
			timer = setTimeout(
				() => reject(new Error("No matching Stripe test webhook received")),
				30000
			);
			eventResolve = (status) => {
				clearTimeout(timer);
				resolve(status);
			};
		});
		try {
			triggerStarted = true;
			await runTrigger(fixtureOrder);
			expect(await received).toBe(200);
		} finally {
			clearTimeout(timer!);
			eventResolve = undefined;
		}
		expect(
			db(`SELECT status FROM public.orders WHERE id = '${fixtureOrder}'::uuid;`)
		).toBe("paid");
		const paidSessionId = (
			JSON.parse(eventBody) as { data: { object: { id: string } } }
		).data.object.id;
		expect(paidSessionId).toMatch(/^cs_test_[A-Za-z0-9]+$/);
		expect(
			db(
				`SELECT stripe_checkout_session_id FROM public.orders WHERE id = '${fixtureOrder}'::uuid;`
			)
		).toBe(paidSessionId);
		expect(
			db(
				`SELECT status FROM public.stock_reservations WHERE order_id = '${fixtureOrder}'::uuid;`
			)
		).toBe("consumed");
		expect(
			db(
				`SELECT stock FROM public.products WHERE id = '${fixtureProduct}'::uuid;`
			)
		).toBe("0");
		expect(
			db(
				`SELECT count(*) FROM public.order_notification_outbox WHERE order_id = '${fixtureOrder}'::uuid AND status = 'pending';`
			)
		).toBe("2");
		const repeat = await fetch(
			`http://127.0.0.1:${nextPort}/api/webhook/stripe`,
			{
				method: "POST",
				headers: {
					"stripe-signature": eventSignature,
					"content-type": "application/json",
				},
				body: eventBody,
			}
		);
		expect(repeat.status).toBe(200);
		expect(
			db(
				`SELECT attempts FROM public.stripe_events WHERE id = '${fixtureEvent}';`
			)
		).toBe("2");
		expect(
			db(
				`SELECT stock FROM public.products WHERE id = '${fixtureProduct}'::uuid;`
			)
		).toBe("0");
		expect(
			db(
				`SELECT count(*) FROM public.order_notification_outbox WHERE order_id = '${fixtureOrder}'::uuid;`
			)
		).toBe("2");

		db(
			`INSERT INTO public.products (id, slug, name, short_description, description, price_cents, stock, active) VALUES ('${expiryProduct}', 'stripe-expiry-${fixtureRun}', 'Test Bible', 'Test', 'Test', 3300, 1, true);`
		);
		expiryProductCreated = true;
		const expiryResult = JSON.parse(
			db(
				`SELECT public.create_checkout_order('${expiryProduct}'::uuid, 1, encode(sha256(convert_to('${randomUUID()}', 'UTF8')), 'hex'), 472, NULL)::text;`
			)
		) as { order_id: string; reservation_id: string; expires_at: string };
		expiryOrder = expiryResult.order_id;
		if (!/^[0-9a-f-]{36}$/.test(expiryOrder))
			throw new Error("Could not create expiry fixture order");
		const sessionExpiry = new Date(Date.now() + 35 * 60 * 1000).toISOString();
		const order: CheckoutOrder = {
			order_id: expiryOrder,
			product_id: expiryProduct,
			product_name: "MAAYAN expiry integration test",
			quantity: 1,
			unit_price_cents: 3300,
			subtotal_cents: 3300,
			discount_cents: 0,
			shipping_cents: 472,
			total_cents: 3772,
			currency: "eur",
			reservation_id: expiryResult.reservation_id,
			expires_at: expiryResult.expires_at,
			stripe_checkout_session_id: null,
			stripe_session_expires_at: sessionExpiry,
			reused: false,
			customer_email: "checkout-e2e@example.test",
		};
		const expirySession = await createStripeCheckoutSession({ order });
		expect(
			db(
				`SELECT stripe_checkout_session_id IS NULL FROM public.orders WHERE id = '${expiryOrder}'::uuid;`
			)
		).toBe("t");
		const expiredReceived = new Promise<number>((resolve, reject) => {
			timer = setTimeout(
				() => reject(new Error("No matching Stripe expiry webhook received")),
				30000
			);
			eventResolve = (status) => {
				clearTimeout(timer);
				resolve(status);
			};
		});
		try {
			await getStripe().checkout.sessions.expire(expirySession.sessionId);
			expect(await expiredReceived).toBe(200);
		} finally {
			clearTimeout(timer!);
			eventResolve = undefined;
		}
		expect(
			db(`SELECT status FROM public.orders WHERE id = '${expiryOrder}'::uuid;`)
		).toBe("cancelled");
		expect(
			db(
				`SELECT stripe_checkout_session_id FROM public.orders WHERE id = '${expiryOrder}'::uuid;`
			)
		).toBe(expirySession.sessionId);
		expect(
			db(
				`SELECT status FROM public.stock_reservations WHERE order_id = '${expiryOrder}'::uuid;`
			)
		).toBe("released");
		expect(
			db(
				`SELECT stock FROM public.products WHERE id = '${expiryProduct}'::uuid;`
			)
		).toBe("1");
		expect(
			db(
				`SELECT count(*) FROM public.order_notification_outbox WHERE order_id = '${expiryOrder}'::uuid;`
			)
		).toBe("0");
		const repeatExpiry = await fetch(
			`http://127.0.0.1:${nextPort}/api/webhook/stripe`,
			{
				method: "POST",
				headers: {
					"stripe-signature": eventSignature,
					"content-type": "application/json",
				},
				body: eventBody,
			}
		);
		expect(repeatExpiry.status).toBe(200);
		expect(
			db(
				`SELECT attempts FROM public.stripe_events WHERE id = '${fixtureEvent}';`
			)
		).toBe("2");
		expect(
			db(
				`SELECT stock FROM public.products WHERE id = '${expiryProduct}'::uuid;`
			)
		).toBe("1");
		cleanupSafe = true;
	}, 90000);
});
