/* Local browser smoke test. All checkout APIs are mocked in the browser; this
 * script never creates Stripe sessions or sends emails. Run after pnpm build. */
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import assert from "node:assert/strict";
import process from "node:process";

const root = process.cwd();
const profile = await mkdtemp("/tmp/opencode/maayan-browser-");
const port = await new Promise((resolve, reject) => {
	const listener = createServer();
	listener.once("error", reject);
	listener.listen(0, "127.0.0.1", () => {
		const address = listener.address();
		listener.close(() => resolve(address.port));
	});
});
const origin = `http://127.0.0.1:${port}`;
const fixtureId = "00000000-0000-4000-8000-000000000001";
const productId = "00000000-0000-4000-8000-000000000002";
let server;
let chrome;
let cdp;

function readyOutput(process, regex, label) {
	return new Promise((resolve, reject) => {
		let output = "";
		const timer = setTimeout(
			() => reject(new Error(`${label} did not start`)),
			20000
		);
		const read = (chunk) => {
			output += chunk.toString();
			const match = output.match(regex);
			if (match) {
				clearTimeout(timer);
				resolve(match);
			}
		};
		process.stdout.on("data", read);
		process.stderr.on("data", read);
		process.once("exit", (code) => {
			clearTimeout(timer);
			reject(new Error(`${label} exited (${code})`));
		});
		process.once("error", reject);
	});
}

class CDP {
	constructor(socket) {
		this.socket = socket;
		this.id = 0;
		this.pending = new Map();
		socket.addEventListener("message", (event) => {
			const message = JSON.parse(event.data);
			if (!message.id) return;
			const pending = this.pending.get(message.id);
			if (!pending) return;
			this.pending.delete(message.id);
			if (message.error) pending.reject(new Error(message.error.message));
			else pending.resolve(message.result);
		});
	}
	call(method, params = {}, sessionId) {
		const id = ++this.id;
		return new Promise((resolve, reject) => {
			this.pending.set(id, { resolve, reject });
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
}

const browserSetup = `(() => {
	const nativeFetch = window.fetch.bind(window);
	window.fetch = async (input, init = {}) => {
		const url = new URL(typeof input === "string" ? input : input.url, location.href);
		if (!url.pathname.startsWith("/api/")) return nativeFetch(input, init);
		const data = init.body ? JSON.parse(init.body) : {};
		const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
		if (url.pathname === "/api/shipping/quote") return json({ pricing: { totalPriceCents: 472 } });
		if (url.pathname === "/api/checkout/initialize") return new Response(null, { status: 204 });
		if (url.pathname === "/api/checkout") {
			const calls = JSON.parse(localStorage.getItem("browser_test_calls") || "[]");
			calls.push(data.checkoutAttemptId);
			localStorage.setItem("browser_test_calls", JSON.stringify(calls));
			if (calls.length === 1) await new Promise((resolve) => { window.__releaseCheckout = resolve; });
			return json({ code: "PAYMENT_SERVICE_UNAVAILABLE", error: "Pago temporalmente no disponible." }, 503);
		}
		if (url.pathname === "/api/checkout/recovery-email/redeem") {
			localStorage.setItem("browser_test_redeemed", "yes");
			return json({ checkoutAttemptId: "${fixtureId}" });
		}
		if (url.pathname === "/api/checkout/recover") return json({ state: "open", checkoutUrl: "https://checkout.stripe.com/c/pay/test" });
		throw new Error("Unmocked API request: " + url.pathname);
	};
})();`;

async function newPage(browserContextId) {
	const target = await cdp.call("Target.createTarget", {
		url: "about:blank",
		...(browserContextId && { browserContextId }),
	});
	const { sessionId } = await cdp.call("Target.attachToTarget", {
		targetId: target.targetId,
		flatten: true,
	});
	await cdp.call("Page.enable", {}, sessionId);
	await cdp.call("Runtime.enable", {}, sessionId);
	await cdp.call("Network.enable", {}, sessionId);
	// No external provider or Stripe page may be contacted by this test.
	await cdp.call("Network.setBlockedURLs", { urls: ["https://*"] }, sessionId);
	await cdp.call(
		"Page.addScriptToEvaluateOnNewDocument",
		{ source: browserSetup },
		sessionId
	);
	return sessionId;
}

async function waitFor(session, predicate) {
	return cdp.evaluate(
		session,
		`new Promise((resolve, reject) => {
		const predicate = () => (${predicate});
		const observer = new MutationObserver(check);
		const timer = setTimeout(() => { observer.disconnect(); reject(new Error("Timed out waiting for browser state")); }, 15000);
		function check() { try { if (predicate()) { clearTimeout(timer); observer.disconnect(); resolve(true); } } catch {} }
		observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
		check();
	})`
	);
}

async function navigate(session, path) {
	await cdp.call("Page.navigate", { url: origin + path }, session);
	await waitFor(
		session,
		'document.body && document.body.innerText.includes("Finalizar compra") || document.body && document.body.innerText.includes("Recuperar una compra")'
	);
}

async function fillForm(session) {
	await waitFor(
		session,
		'document.querySelector("form input[name=firstName]")'
	);
	await cdp.evaluate(
		session,
		`(() => {
		const fields = { firstName: "Ana", lastName: "Prueba", email: "ana@example.test", phone: "+34600000000", addressLine1: "Calle 1", city: "Madrid", province: "Madrid", postalCode: "28001" };
		for (const [name, value] of Object.entries(fields)) {
			const input = document.querySelector('input[name="' + name + '"]');
			Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value);
			input.dispatchEvent(new Event("input", { bubbles: true }));
			input.dispatchEvent(new Event("change", { bubbles: true }));
		}
		const checkbox = document.querySelector('input[type="checkbox"]');
		if (!checkbox.checked) checkbox.click();
	})()`
	);
	await waitFor(
		session,
		'document.querySelector("form button[type=submit]") && !document.querySelector("form button[type=submit]").disabled'
	);
}

try {
	server = spawn(
		process.execPath,
		[
			"node_modules/next/dist/bin/next",
			"start",
			"-H",
			"127.0.0.1",
			"-p",
			String(port),
		],
		{
			cwd: root,
			env: {
				...process.env,
				APP_URL: origin,
				NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:1",
				SUPABASE_SECRET_KEY: "",
				STRIPE_SECRET_KEY: "",
				RESEND_API_KEY: "",
				SENDCLOUD_API_KEY: "",
				CHECKOUT_ENABLED: "false",
				CHECKOUT_RECOVERY_EMAIL_ENABLED: "false",
			},
			stdio: ["ignore", "pipe", "pipe"],
		}
	);
	await readyOutput(server, /Ready in/, "Next server");
	chrome = spawn(
		"google-chrome",
		[
			"--headless=new",
			"--no-sandbox",
			"--disable-gpu",
			"--disable-dev-shm-usage",
			"--disable-background-networking",
			"--no-first-run",
			"--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1",
			"--remote-debugging-port=0",
			`--user-data-dir=${profile}`,
			"about:blank",
		],
		{ stdio: ["ignore", "pipe", "pipe"] }
	);
	const match = await readyOutput(
		chrome,
		/DevTools listening on (ws:\/\/[^\s]+)/,
		"Chrome"
	);
	const socket = new WebSocket(match[1]);
	await new Promise((resolve, reject) => {
		socket.addEventListener("open", resolve, { once: true });
		socket.addEventListener("error", reject, { once: true });
	});
	cdp = new CDP(socket);
	const first = await newPage();
	await navigate(first, "/checkout");
	await cdp.evaluate(
		first,
		`localStorage.setItem("maayan_cart_v2", JSON.stringify([{ product: { id: "${productId}", name: "Biblia de prueba", short_description: "Edición", price_cents: 3300, stock: 5, image_paths: [] }, quantity: 1 }])); location.reload();`
	);
	await waitFor(
		first,
		'document.body && document.body.innerText.includes("Biblia de prueba")'
	);
	await fillForm(first);
	await cdp.evaluate(first, 'document.querySelector("form").requestSubmit()');
	await waitFor(first, 'typeof window.__releaseCheckout === "function"');
	const second = await newPage();
	await navigate(second, "/checkout");
	await waitFor(second, 'document.querySelector("form input[name=firstName]")');
	assert.equal(
		await cdp.evaluate(
			second,
			'document.querySelector("form button[type=submit]").disabled'
		),
		true
	);
	assert.equal(
		await cdp.evaluate(
			second,
			'JSON.parse(localStorage.getItem("browser_test_calls")).length'
		),
		1
	);
	await cdp.evaluate(first, "window.__releaseCheckout()");
	await waitFor(
		second,
		'document.body && document.body.innerText.includes("Compra iniciada")'
	);
	await fillForm(second);
	await cdp.evaluate(second, 'document.querySelector("form").requestSubmit()');
	await waitFor(
		second,
		'document.body && document.body.innerText.includes("Pago temporalmente no disponible")'
	);
	const attempts = await cdp.evaluate(
		second,
		'JSON.parse(localStorage.getItem("browser_test_calls"))'
	);
	assert.equal(attempts.length, 2);
	assert.equal(attempts[0], attempts[1]);
	const privateContext = await cdp.call("Target.createBrowserContext");
	const emailPage = await newPage(privateContext.browserContextId);
	await navigate(emailPage, `/checkout/recover#token=${"A".repeat(43)}`);
	await waitFor(
		emailPage,
		'document.body && document.body.innerText.includes("Confirmar recuperación")'
	);
	assert.equal(await cdp.evaluate(emailPage, "location.hash"), "");
	assert.equal(
		await cdp.evaluate(
			emailPage,
			'localStorage.getItem("browser_test_redeemed")'
		),
		null
	);
	await cdp.evaluate(
		emailPage,
		'Array.from(document.querySelectorAll("button")).find((button) => button.textContent.includes("Confirmar recuperación")).click()'
	);
	await waitFor(
		emailPage,
		'document.body && document.body.innerText.includes("Compra iniciada")'
	);
	assert.equal(
		await cdp.evaluate(
			emailPage,
			'JSON.parse(localStorage.getItem("maayan_checkout_attempt_v1")).id'
		),
		fixtureId
	);
	await cdp.evaluate(
		emailPage,
		'Array.from(document.querySelectorAll("button")).find((button) => button.textContent.includes("Consultar mi compra")).click()'
	);
	await waitFor(
		emailPage,
		'document.body && document.body.innerText.includes("Continuar el pago en Stripe")'
	);
	console.log(
		"PASS: Two real browser tabs reuse one attempt; email recovery requires confirmation and restores the purchase in a separate browser context. APIs were mocked."
	);
} finally {
	cdp?.socket.close();
	await Promise.all(
		[chrome, server].filter(Boolean).map(async (child) => {
			if (child.exitCode !== null || child.signalCode !== null) return;
			await new Promise((resolve) => {
				child.once("exit", resolve);
				child.kill("SIGTERM");
			});
		})
	);
	await rm(profile, {
		recursive: true,
		force: true,
		maxRetries: 5,
		retryDelay: 100,
	});
}
