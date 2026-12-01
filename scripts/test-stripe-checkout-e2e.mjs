/* Opt-in: creates a Stripe test-mode payment and isolated local fixtures.
 * No live keys, real recipients, real Sendcloud, Redis or Resend are allowed. */
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { createServer as createTcpServer } from "node:net";
import { resolve } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import Stripe from "stripe";

if (process.env.RUN_REAL_CHECKOUT_E2E !== "1")
	throw new Error(
		"Set RUN_REAL_CHECKOUT_E2E=1 to run this Stripe test-mode fixture"
	);
if (!/^sk_test_/.test(process.env.STRIPE_SECRET_KEY ?? ""))
	throw new Error("A Stripe test key is required");
if (
	!/^http:\/\/(localhost|127\.0\.0\.1):54321\/?$/.test(
		process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""
	)
)
	throw new Error("Local Supabase is required");
if (
	!process.env.SUPABASE_SECRET_KEY ||
	!process.env.CHECKOUT_ACCESS_TOKEN_SECRET ||
	!process.env.CHECKOUT_REQUEST_HASH_SECRET
)
	throw new Error("Local checkout secrets are required");

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
const configured = await stripe.webhookEndpoints.list({ limit: 100 });
if (
	configured.has_more ||
	configured.data.some(
		(endpoint) =>
			endpoint.status === "enabled" &&
			!endpoint.livemode &&
			(endpoint.enabled_events.includes("*") ||
				endpoint.enabled_events.some((event) =>
					event.startsWith("checkout.session.")
				))
	)
) {
	throw new Error(
		"Enabled test Checkout webhooks must be reviewed before creating Stripe fixtures"
	);
}

const dbUrl = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const productId = randomUUID();
const runId = randomUUID();
const profile = await mkdtemp("/tmp/opencode/maayan-stripe-e2e-");
let productCreated = false;
let cleanupSafe = false;
let paymentSubmitted = false;
let eventId = "";
let orderId = "";
let sessionId;
let next;
let chrome;
let listener;
let proxy;
let cdp;
let resolveWebhook;
let webhookTimer;

function db(sql) {
	return execFileSync(
		"psql",
		[dbUrl, "-XAtq", "-v", "ON_ERROR_STOP=1", "-c", sql],
		{ encoding: "utf8" }
	).trim();
}
function readyOutput(child, pattern, label) {
	return new Promise((resolvePromise, reject) => {
		let output = "";
		const timer = setTimeout(
			() => reject(new Error(`${label} did not start`)),
			30000
		);
		const read = (chunk) => {
			output += chunk.toString();
			const match = output.match(pattern);
			if (match) {
				clearTimeout(timer);
				resolvePromise(match);
			}
		};
		child.stdout.on("data", read);
		child.stderr.on("data", read);
		child.once("exit", (code) => {
			clearTimeout(timer);
			reject(new Error(`${label} exited (${code})`));
		});
		child.once("error", reject);
	});
}
async function unusedPort() {
	return new Promise((resolvePromise, reject) => {
		const server = createTcpServer();
		server.once("error", reject);
		server.listen(0, "127.0.0.1", () => {
			const address = server.address();
			server.close(() => resolvePromise(address.port));
		});
	});
}
async function stop(child, processGroup = false) {
	if (!child || child.exitCode !== null || child.signalCode !== null) return;
	await new Promise((resolvePromise) => {
		const signal = (name) => {
			try {
				if (processGroup) process.kill(-child.pid, name);
				else child.kill(name);
			} catch {
				/* The child may already have exited. */
			}
		};
		const timer = setTimeout(() => signal("SIGKILL"), 5000);
		child.once("exit", () => {
			clearTimeout(timer);
			resolvePromise();
		});
		signal("SIGTERM");
	});
}

class CDP {
	constructor(socket) {
		this.socket = socket;
		this.id = 0;
		this.pending = new Map();
		this.events = new Set();
		this.waiters = new Set();
		socket.addEventListener("message", (event) => {
			const message = JSON.parse(event.data);
			if (message.id) {
				const pending = this.pending.get(message.id);
				if (!pending) return;
				this.pending.delete(message.id);
				clearTimeout(pending.timer);
				if (message.error) pending.reject(new Error(message.error.message));
				else pending.resolve(message.result);
			} else {
				for (const handler of this.events) handler(message);
			}
		});
	}
	call(method, params = {}, sessionId) {
		const id = ++this.id;
		return new Promise((resolvePromise, reject) => {
			const timer = setTimeout(() => {
				this.pending.delete(id);
				reject(new Error(`Chrome command timed out: ${method}`));
			}, 65000);
			this.pending.set(id, { resolve: resolvePromise, reject, timer });
			this.socket.send(
				JSON.stringify({ id, method, params, ...(sessionId && { sessionId }) })
			);
		});
	}
	async evaluate(sessionId, expression) {
		const result = await this.call(
			"Runtime.evaluate",
			{ expression, awaitPromise: true, returnByValue: true },
			sessionId
		);
		if (result.exceptionDetails)
			throw new Error(
				result.exceptionDetails.exception?.description ??
					result.exceptionDetails.text
			);
		return result.result.value;
	}
	waitForNavigation(sessionId, predicate) {
		return new Promise((resolvePromise, reject) => {
			const timer = setTimeout(() => {
				cancel();
				reject(new Error("Browser navigation timed out"));
			}, 60000);
			const cancel = () => {
				clearTimeout(timer);
				this.events.delete(handler);
				this.waiters.delete(cancel);
			};
			const handler = (message) => {
				if (
					message.sessionId === sessionId &&
					message.method === "Page.frameNavigated" &&
					!message.params.frame.parentId &&
					predicate(message.params.frame.url)
				) {
					cancel();
					resolvePromise();
				}
			};
			this.events.add(handler);
			this.waiters.add(cancel);
		});
	}
	close() {
		for (const cancel of this.waiters) cancel();
		for (const pending of this.pending.values()) {
			clearTimeout(pending.timer);
			pending.reject(new Error("Chrome session closed"));
		}
		this.pending.clear();
		this.socket.close();
	}
}

async function waitFor(session, predicate, label, timeout = 30000) {
	try {
		return await cdp.evaluate(
			session,
			`new Promise((resolve, reject) => {
			const predicate = () => (${predicate});
			const observer = new MutationObserver(check);
			const timer = setTimeout(() => { observer.disconnect(); reject(new Error("Timeout")); }, ${timeout});
			function check() { try { if (predicate()) { clearTimeout(timer); observer.disconnect(); resolve(true); } } catch {} }
			observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
			check();
		})`
		);
	} catch {
		// Only structural field descriptors are emitted, never values or URLs.
		const fields = await cdp.evaluate(
			session,
			`Array.from(document.querySelectorAll("input,select,iframe,button")).map((e) => ({ tag: e.tagName, id: e.id, name: e.name, type: e.type, placeholder: e.placeholder })).slice(0, 40)`
		);
		const shadows = await cdp.evaluate(
			session,
			`Array.from(document.querySelectorAll("*")).filter((e) => e.shadowRoot).map((e) => ({ tag: e.tagName, id: e.id, fieldCount: e.shadowRoot.querySelectorAll("input,select,button").length })).slice(0, 20)`
		);
		const text = await cdp.evaluate(
			session,
			`String(document.body?.innerText ?? "").slice(0, 1000).replace(/https?:\\/\\/\\S+/g, "[url]").replace(/(?:cs|pi)_[A-Za-z0-9_]+/g, "[id]").replace(/[A-Za-z0-9.+_-]+@[A-Za-z0-9.-]+/g, "[email]")`
		);
		const tree = await cdp.call("Page.getFrameTree", {}, session);
		const frameInfo = [];
		const collect = (node) => {
			let host;
			try {
				host = new URL(node.frame.url).hostname;
			} catch {
				/* local or empty frame */
			}
			frameInfo.push({ id: node.frame.id, name: node.frame.name, host });
			for (const child of node.childFrames ?? []) collect(child);
		};
		collect(tree.frameTree);
		const targets = await cdp.call("Target.getTargets");
		const targetInfo = targets.targetInfos.map((target) => {
			let host = "";
			try {
				host = new URL(target.url).hostname;
			} catch {
				/* local or empty target */
			}
			return { type: target.type, targetId: target.targetId, host };
		});
		const stripeFrames = [];
		for (const target of targetInfo.filter(
			(item) => item.type === "iframe" && item.host === "js.stripe.com"
		)) {
			try {
				const attached = await cdp.call("Target.attachToTarget", {
					targetId: target.targetId,
					flatten: true,
				});
				await cdp.call("Runtime.enable", {}, attached.sessionId);
				const inputs = await cdp.evaluate(
					attached.sessionId,
					`Array.from(document.querySelectorAll("input,select,button")).map((e) => ({ tag: e.tagName, id: e.id, name: e.name, type: e.type, placeholder: e.placeholder })).slice(0, 20)`
				);
				stripeFrames.push({ targetId: target.targetId, inputs });
			} catch {
				stripeFrames.push({ targetId: target.targetId, unavailable: true });
			}
		}
		throw new Error(
			`${label} timed out; page: ${text}; visible fields: ${JSON.stringify(fields)}; shadow roots: ${JSON.stringify(shadows)}; frames: ${JSON.stringify(frameInfo)}; targets: ${JSON.stringify(targetInfo)}; Stripe frame fields: ${JSON.stringify(stripeFrames)}`
		);
	}
}

async function input(session, selectors, text, required = true) {
	const found = await cdp.evaluate(
		session,
		`(() => {
		const element = ${JSON.stringify(selectors)}.map((selector) => document.querySelector(selector)).find((candidate) => candidate && candidate.getClientRects().length);
		if (!element) return false;
		element.focus(); return true;
	})()`
	);
	if (!found) {
		if (required)
			throw new Error(
				`Missing expected payment field: ${selectors.join(", ")}`
			);
		return;
	}
	await cdp.call("Input.insertText", { text }, session);
	await cdp.call(
		"Input.dispatchKeyEvent",
		{ type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 },
		session
	);
	await cdp.call(
		"Input.dispatchKeyEvent",
		{ type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 },
		session
	);
}

async function findStripePaymentFrame() {
	await cdp.call("Target.setDiscoverTargets", { discover: true });
	return new Promise((resolvePromise, reject) => {
		const seen = new Set();
		let finished = false;
		const timer = setTimeout(() => {
			finished = true;
			cdp.events.delete(onTarget);
			reject(new Error("Stripe payment frame did not become available"));
		}, 45000);
		const inspect = (target) => {
			let host;
			try {
				host = new URL(target.url).hostname;
			} catch {
				return;
			}
			if (
				finished ||
				target.type !== "iframe" ||
				host !== "js.stripe.com" ||
				seen.has(target.targetId)
			)
				return;
			seen.add(target.targetId);
			void (async () => {
				try {
					const attached = await cdp.call("Target.attachToTarget", {
						targetId: target.targetId,
						flatten: true,
					});
					await cdp.call("Runtime.enable", {}, attached.sessionId);
					await cdp.evaluate(
						attached.sessionId,
						`new Promise((resolve, reject) => {
						const observer = new MutationObserver(check);
						const timeout = setTimeout(() => { observer.disconnect(); reject(new Error("Not a payment frame")); }, 35000);
						function check() { if (document.querySelector('#payment-numberInput')) { clearTimeout(timeout); observer.disconnect(); resolve(true); } }
						observer.observe(document, { subtree: true, childList: true }); check();
					})`
					);
					if (!finished) {
						finished = true;
						clearTimeout(timer);
						cdp.events.delete(onTarget);
						resolvePromise(attached.sessionId);
					}
				} catch {
					/* Other Stripe frames are expected not to contain payment fields. */
				}
			})();
		};
		const onTarget = (message) => {
			if (
				message.method === "Target.targetCreated" ||
				message.method === "Target.targetInfoChanged"
			)
				inspect(message.params.targetInfo);
		};
		cdp.events.add(onTarget);
		void cdp
			.call("Target.getTargets")
			.then((result) => result.targetInfos.forEach(inspect))
			.catch((error) => {
				if (!finished) {
					finished = true;
					clearTimeout(timer);
					cdp.events.delete(onTarget);
					reject(error);
				}
			});
	});
}

async function cleanupUnpaidFixture(existing) {
	const row = db(
		`SELECT stripe_checkout_session_id || '|' || status || '|' || total_cents || '|' || currency FROM public.orders WHERE id = '${existing}'::uuid;`
	).split("|");
	const [id, status, total, currency] = row;
	if (
		!/^cs_test_[A-Za-z0-9]+$/.test(id) ||
		status !== "pending_payment" ||
		total !== "3772" ||
		currency !== "eur"
	)
		throw new Error("Uncertain local fixture");
	let checkout = await stripe.checkout.sessions.retrieve(id);
	if (
		checkout.livemode ||
		checkout.status !== "open" ||
		checkout.payment_status !== "unpaid" ||
		checkout.payment_intent !== null ||
		checkout.metadata?.order_id !== existing ||
		checkout.client_reference_id !== existing ||
		checkout.amount_total !== 3772 ||
		checkout.currency !== "eur"
	)
		throw new Error("Uncertain Stripe fixture");
	checkout = await stripe.checkout.sessions.expire(id);
	if (
		checkout.status !== "expired" ||
		checkout.payment_status !== "unpaid" ||
		checkout.payment_intent !== null
	)
		throw new Error("Uncertain expiry");
	if (
		db(
			`SELECT public.apply_verified_stripe_checkout('${existing}'::uuid, '${id}', 3772, 'eur', 'expired', NULL);`
		) !== "cancelled"
	)
		throw new Error("Uncertain order transition");
	const safe = db(
		`SELECT (SELECT count(*) FROM public.order_items WHERE product_id = '${productId}'::uuid) || '|' || (SELECT status FROM public.stock_reservations WHERE order_id = '${existing}'::uuid);`
	);
	if (safe !== "1|released") throw new Error("Unexpected fixture state");
	db(
		`BEGIN; DELETE FROM public.orders WHERE id = '${existing}'::uuid; DELETE FROM public.products WHERE id = '${productId}'::uuid; COMMIT;`
	);
}

try {
	db(
		`INSERT INTO public.products (id, slug, name, short_description, description, price_cents, stock, active) VALUES ('${productId}', 'browser-e2e-${runId}', 'Test Bible', 'Test', 'Test', 3300, 1, true);`
	);
	productCreated = true;
	const nextPort = await unusedPort();
	const origin = `http://127.0.0.1:${nextPort}`;
	proxy = createHttpServer((request, response) => {
		const chunks = [];
		request.on("data", (chunk) => chunks.push(chunk));
		request.on("end", () => {
			void (async () => {
				const body = Buffer.concat(chunks).toString("utf8");
				let event;
				try {
					event = JSON.parse(body);
				} catch {
					response.writeHead(400).end();
					return;
				}
				const candidate = event.data?.object?.client_reference_id;
				if (
					event.livemode !== false ||
					event.type !== "checkout.session.completed" ||
					!/^[0-9a-f-]{36}$/.test(candidate ?? "") ||
					!/^evt_[A-Za-z0-9]+$/.test(event.id ?? "")
				) {
					response.writeHead(204).end();
					return;
				}
				const belongs = db(
					`SELECT EXISTS (SELECT 1 FROM public.order_items WHERE order_id = '${candidate}'::uuid AND product_id = '${productId}'::uuid);`
				);
				if (belongs !== "t") {
					response.writeHead(204).end();
					return;
				}
				const signature = request.headers["stripe-signature"];
				if (typeof signature !== "string") {
					response.writeHead(400).end();
					return;
				}
				try {
					const forwarded = await fetch(`${origin}/api/webhook/stripe`, {
						method: "POST",
						headers: {
							"stripe-signature": signature,
							"content-type": "application/json",
						},
						body,
					});
					response.writeHead(forwarded.status).end();
					eventId = event.id;
					orderId = candidate;
					resolveWebhook?.(forwarded.status);
				} catch {
					response.writeHead(503).end();
					resolveWebhook?.(503);
				}
			})();
		});
	});
	await new Promise((resolvePromise, reject) => {
		proxy.once("error", reject);
		proxy.listen(0, "127.0.0.1", resolvePromise);
	});
	const proxyPort = proxy.address().port;
	listener = spawn(
		"./node_modules/.bin/stripe",
		[
			"listen",
			"--skip-update",
			"--color",
			"off",
			"--events",
			"checkout.session.completed",
			"--forward-to",
			`http://127.0.0.1:${proxyPort}/webhook`,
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
	const preload = pathToFileURL(
		resolve("tests/mocks/checkout-e2e-preload.mjs")
	).href;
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
				APP_URL: origin,
				STRIPE_WEBHOOK_SECRET: webhookSecret,
				MAAYAN_CHECKOUT_E2E: "1",
				NODE_OPTIONS: `--import=${preload}`,
				CHECKOUT_ENABLED: "true",
				CHECKOUT_RECOVERY_EMAIL_ENABLED: "false",
				RESEND_API_KEY: "",
				SENDCLOUD_API_KEY: "fixture",
				SENDCLOUD_API_SECRET: "fixture",
				SENDCLOUD_ORIGIN_POSTAL_CODE: "28001",
				UPSTASH_REDIS_REST_URL: "https://mock-upstash.invalid",
				UPSTASH_REDIS_REST_TOKEN: "fixture",
				RATE_LIMIT_HASH_SECRET: "fixture-rate-limit-secret",
			},
			stdio: ["ignore", "pipe", "pipe"],
		}
	);
	await readyOutput(next, /Ready in/, "Next server");
	const preflight = await fetch(`${origin}/api/shipping/quote`, {
		method: "POST",
		headers: { "content-type": "application/json", "x-real-ip": "127.0.0.1" },
		body: JSON.stringify({ country: "ES", postalCode: "28001", quantity: 1 }),
	});
	const preflightBody = await preflight.json();
	if (!preflight.ok || preflightBody.pricing?.totalPriceCents !== 472) {
		throw new Error(
			`Local simulated quote failed: HTTP ${preflight.status}, code ${String(preflightBody.code ?? "unknown")}`
		);
	}
	chrome = spawn(
		"google-chrome",
		[
			"--headless=new",
			"--no-sandbox",
			"--disable-gpu",
			"--disable-dev-shm-usage",
			"--disable-background-networking",
			"--no-first-run",
			"--remote-debugging-port=0",
			`--user-data-dir=${profile}`,
			"about:blank",
		],
		{ stdio: ["ignore", "pipe", "pipe"], detached: true }
	);
	const [, socketUrl] = await readyOutput(
		chrome,
		/DevTools listening on (ws:\/\/[^\s]+)/,
		"Chrome"
	);
	const socket = new WebSocket(socketUrl);
	await new Promise((resolvePromise, reject) => {
		socket.addEventListener("open", resolvePromise, { once: true });
		socket.addEventListener("error", reject, { once: true });
	});
	cdp = new CDP(socket);
	const target = await cdp.call("Target.createTarget", { url: "about:blank" });
	const { sessionId: browser } = await cdp.call("Target.attachToTarget", {
		targetId: target.targetId,
		flatten: true,
	});
	await cdp.call("Page.enable", {}, browser);
	await cdp.call("Runtime.enable", {}, browser);
	await cdp.call("Network.enable", {}, browser);
	await cdp.call(
		"Network.setExtraHTTPHeaders",
		{ headers: { "x-real-ip": "127.0.0.1" } },
		browser
	);
	await cdp.call(
		"Network.setBlockedURLs",
		{
			urls: [
				"https://va.vercel-scripts.com/*",
				"https://vitals.vercel-insights.com/*",
			],
		},
		browser
	);
	await cdp.call("Page.navigate", { url: `${origin}/checkout` }, browser);
	await waitFor(
		browser,
		'document.body && document.body.innerText.includes("Finalizar compra")',
		"Checkout page"
	);
	await cdp.evaluate(
		browser,
		`localStorage.setItem("maayan_cart_v2", JSON.stringify([{ product: { id: "${productId}", name: "Test Bible", short_description: "Test", price_cents: 3300, stock: 1, image_paths: [] }, quantity: 1 }])); location.reload();`
	);
	await waitFor(
		browser,
		'document.querySelector("form input[name=firstName]")',
		"Checkout form"
	);
	await cdp.evaluate(
		browser,
		`(() => {
		const fields = { firstName: "Test", lastName: "Customer", email: "checkout-e2e@example.test", phone: "+34600000000", addressLine1: "Test 1", city: "Madrid", province: "Madrid", postalCode: "28001" };
		for (const [name, value] of Object.entries(fields)) {
			const element = document.querySelector('input[name="' + name + '"]');
			Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(element, value);
			element.dispatchEvent(new Event("input", { bubbles: true }));
			element.dispatchEvent(new Event("change", { bubbles: true }));
		}
		const checkbox = document.querySelector('input[type="checkbox"]'); if (!checkbox.checked) checkbox.click();
	})()`
	);
	await waitFor(
		browser,
		'document.querySelector("form button[type=submit]") && !document.querySelector("form button[type=submit]").disabled',
		"Simulated shipping quote"
	);
	const stripeNavigation = cdp.waitForNavigation(
		browser,
		(url) => new URL(url).hostname === "checkout.stripe.com"
	);
	await cdp.evaluate(browser, 'document.querySelector("form").requestSubmit()');
	await stripeNavigation;
	const paymentFrame = await findStripePaymentFrame();
	const stored = db(
		`SELECT o.id || '|' || o.stripe_checkout_session_id FROM public.orders o JOIN public.order_items i ON i.order_id = o.id WHERE i.product_id = '${productId}'::uuid;`
	).split("|");
	orderId = stored[0];
	sessionId = stored[1];
	if (
		!/^[0-9a-f-]{36}$/.test(orderId) ||
		!/^cs_test_[A-Za-z0-9]+$/.test(sessionId)
	)
		throw new Error("Unsafe or missing test checkout session");
	const session = await stripe.checkout.sessions.retrieve(sessionId);
	assert.equal(session.livemode, false);
	assert.equal(session.status, "open");
	assert.equal(session.payment_status, "unpaid");
	assert.equal(session.amount_total, 3772);
	assert.equal(session.currency, "eur");
	assert.deepEqual(session.payment_method_types, ["card"]);
	assert.equal(session.metadata?.order_id, orderId);
	assert.ok(
		await cdp.evaluate(
			browser,
			`location.href === ${JSON.stringify(session.url)}`
		),
		"Browser is not on the verified Stripe test session"
	);
	await input(
		paymentFrame,
		["#linkAuthentication-emailInput", 'input[name="email"]'],
		"checkout-e2e@example.test"
	);
	await input(
		paymentFrame,
		["#payment-numberInput", 'input[name="number"]'],
		"4242424242424242"
	);
	await input(
		paymentFrame,
		["#payment-expiryInput", 'input[name="expiry"]'],
		"1234"
	);
	await input(paymentFrame, ["#payment-cvcInput", 'input[name="cvc"]'], "123");
	await input(
		paymentFrame,
		["#payment-nameInput", 'input[name="name"]'],
		"Test Customer",
		false
	);
	await cdp.evaluate(
		paymentFrame,
		`(() => {
		const select = document.querySelector('#payment-countryInput, select[name="country"]');
		if (select && Array.from(select.options).some((option) => option.value === "ES")) { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, "ES"); select.dispatchEvent(new Event("change", { bubbles: true })); }
	})()`
	);
	await input(
		paymentFrame,
		[
			"#payment-postalCodeInput",
			'input[name="postalCode"]',
			'input[autocomplete="postal-code"]',
		],
		"28001",
		false
	);
	const webhook = new Promise((resolvePromise, reject) => {
		webhookTimer = setTimeout(
			() => reject(new Error("Stripe test webhook was not received")),
			60000
		);
		resolveWebhook = (status) => {
			clearTimeout(webhookTimer);
			resolvePromise(status);
		};
	});
	void webhook.catch(() => {});
	const successNavigation = cdp.waitForNavigation(browser, (url) =>
		url.startsWith(`${origin}/checkout/success`)
	);
	void successNavigation.catch(() => {});
	paymentSubmitted = true;
	const clicked = await cdp.evaluate(
		paymentFrame,
		`(() => { const button = document.querySelector('button[type="submit"]'); if (!button || button.disabled) return false; button.click(); return true; })()`
	);
	if (!clicked) throw new Error("Stripe payment submit button was unavailable");
	assert.equal(await webhook, 200);
	await successNavigation;
	assert.equal(
		db(`SELECT status FROM public.orders WHERE id = '${orderId}'::uuid;`),
		"paid"
	);
	assert.equal(
		db(
			`SELECT status FROM public.stock_reservations WHERE order_id = '${orderId}'::uuid;`
		),
		"consumed"
	);
	assert.equal(
		db(`SELECT stock FROM public.products WHERE id = '${productId}'::uuid;`),
		"0"
	);
	assert.equal(
		db(
			`SELECT count(*) FROM public.order_notification_outbox WHERE order_id = '${orderId}'::uuid AND status = 'pending';`
		),
		"2"
	);
	const paid = await stripe.checkout.sessions.retrieve(sessionId);
	assert.equal(paid.livemode, false);
	assert.equal(paid.status, "complete");
	assert.equal(paid.payment_status, "paid");
	cleanupSafe = true;
} finally {
	clearTimeout(webhookTimer);
	cdp?.close();
	await Promise.all([stop(chrome, true), stop(listener), stop(next)]);
	if (proxy) {
		proxy.closeAllConnections();
		await new Promise((resolvePromise) => proxy.close(resolvePromise));
	}
	await rm(profile, {
		recursive: true,
		force: true,
		maxRetries: 5,
		retryDelay: 100,
	});
	if (productCreated && cleanupSafe) {
		const count = db(
			`SELECT count(*) FROM public.order_items WHERE product_id = '${productId}'::uuid;`
		);
		if (count !== "1" || !/^evt_[A-Za-z0-9]+$/.test(eventId)) {
			console.warn(`Unexpected fixture state; preserve product ${productId}`);
			process.exitCode = 1;
		} else {
			db(
				`BEGIN; DELETE FROM public.stripe_events WHERE id = '${eventId}'; DELETE FROM public.orders WHERE id = '${orderId}'::uuid; DELETE FROM public.products WHERE id = '${productId}'::uuid; COMMIT;`
			);
			console.log(
				"PASS: Browser checkout, simulated shipping, Stripe test-card payment, signed webhook, stock consumption and notification queue; local fixture removed."
			);
		}
	} else if (productCreated) {
		const existing = db(
			`SELECT o.id FROM public.orders o JOIN public.order_items i ON i.order_id = o.id WHERE i.product_id = '${productId}'::uuid;`
		);
		if (!existing)
			db(`DELETE FROM public.products WHERE id = '${productId}'::uuid;`);
		else if (!paymentSubmitted && /^[0-9a-f-]{36}$/.test(existing)) {
			try {
				await cleanupUnpaidFixture(existing);
				console.warn(
					"Expired the verified unpaid Stripe test session and removed its isolated local fixture."
				);
			} catch {
				console.warn(
					`Preserved local checkout test fixture product ${productId}, order ${existing}; verify Stripe test state before cleanup.`
				);
			}
		} else
			console.warn(
				`Preserved local checkout test fixture product ${productId}, order ${existing}; verify Stripe test state before cleanup.`
			);
	}
}
