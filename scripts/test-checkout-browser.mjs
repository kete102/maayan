/* Local browser smoke test. All checkout APIs are mocked in the browser; this
 * script never creates Stripe sessions or sends emails. Run after pnpm build. */
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import assert from "node:assert/strict";
import process from "node:process";

const root = process.cwd();
const existingOrigin = process.env.CHECKOUT_BROWSER_TEST_ORIGIN;
if (
	existingOrigin &&
	!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(existingOrigin)
) {
	throw new Error(
		"An existing browser-test server must use a local HTTP origin"
	);
}
const profile = await mkdtemp("/tmp/opencode/maayan-browser-");
const port = existingOrigin
	? null
	: await new Promise((resolve, reject) => {
			const listener = createServer();
			listener.once("error", reject);
			listener.listen(0, "127.0.0.1", () => {
				const address = listener.address();
				listener.close(() => resolve(address.port));
			});
		});
const origin = existingOrigin ?? `http://127.0.0.1:${port}`;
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
		if (url.pathname === "/api/shipping/quote") {
			if (localStorage.getItem("browser_test_quote_fail") === "1") return json({ error: "Unavailable" }, 503);
			return json({ pricing: { totalPriceCents: 472 } });
		}
		if (url.pathname === "/api/checkout/initialize") return new Response(null, { status: 204 });
		if (url.pathname === "/api/checkout") {
			if (data.discountCode === "INVALID") return json({ code: "INVALID_DISCOUNT_CODE", error: "El código de descuento no es válido." }, 422);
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
		if (url.pathname === "/api/checkout/recovery-email") {
			if (localStorage.getItem("browser_test_email_fail") === "1") return json({ error: "Unavailable" }, 503);
			return json({ ok: true }, 202);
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

async function waitForImage(session, selector) {
	return cdp.evaluate(
		session,
		`new Promise((resolve, reject) => {
			const image = document.querySelector(${JSON.stringify(selector)});
			if (!image) return reject(new Error("Image not found"));
			const timer = setTimeout(() => reject(new Error("Image load timed out")), 15000);
			const finish = () => {
				clearTimeout(timer);
				image.removeEventListener("load", finish);
				image.removeEventListener("error", finish);
				if (image.naturalWidth > 0) resolve(true);
				else reject(new Error("Image failed to load"));
			};
			if (image.complete) return finish();
			image.addEventListener("load", finish, { once: true });
			image.addEventListener("error", finish, { once: true });
		})`
	);
}

async function assertImageFillsFrame(session, selector) {
	const image = await cdp.evaluate(
		session,
		`(() => {
			const image = document.querySelector(${JSON.stringify(selector)});
			const style = getComputedStyle(image);
			const bounds = image.getBoundingClientRect();
			return { fit: style.objectFit, padding: style.padding, width: bounds.width, height: bounds.height };
		})()`
	);
	assert.equal(image.fit, "cover");
	assert.equal(image.padding, "0px");
	assert.ok(Math.abs(image.width / image.height - 0.75) < 0.01);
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

async function setInput(session, name, value) {
	await cdp.evaluate(
		session,
		`(() => {
			const input = document.querySelector('input[name="' + ${JSON.stringify(name)} + '"]');
			Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(value)});
			input.dispatchEvent(new Event("input", { bubbles: true }));
			input.dispatchEvent(new Event("change", { bubbles: true }));
		})()`
	);
}

async function testMobileCheckout() {
	const context = await cdp.call("Target.createBrowserContext");
	const mobile = await newPage(context.browserContextId);
	await cdp.call(
		"Emulation.setDeviceMetricsOverride",
		{ width: 320, height: 800, deviceScaleFactor: 1, mobile: true },
		mobile
	);
	await navigate(mobile, "/checkout");
	await cdp.evaluate(
		mobile,
		`localStorage.setItem("maayan_cart_v2", JSON.stringify([{ product: { id: "${productId}", name: "Biblia de prueba", short_description: "Edición", price_cents: 3300, stock: 5, image_paths: [] }, quantity: 1 }])); localStorage.setItem("browser_test_quote_fail", "1"); location.reload();`
	);
	await waitFor(mobile, 'document.querySelector("form input[name=firstName]")');

	for (const width of [320, 375, 390, 768]) {
		await cdp.call(
			"Emulation.setDeviceMetricsOverride",
			{ width, height: 800, deviceScaleFactor: 1, mobile: true },
			mobile
		);
		const dimensions = await cdp.evaluate(
			mobile,
			`({ viewport: document.documentElement.clientWidth, content: document.documentElement.scrollWidth })`
		);
		assert.ok(
			dimensions.content <= dimensions.viewport,
			`Horizontal overflow at ${width}px: ${JSON.stringify(dimensions)}`
		);
	}
	await cdp.call(
		"Emulation.setDeviceMetricsOverride",
		{ width: 320, height: 800, deviceScaleFactor: 1, mobile: true },
		mobile
	);
	const unlabeled = await cdp.evaluate(
		mobile,
		`Array.from(document.querySelectorAll("form input, form select, form textarea")).filter((element) => !element.labels?.length && !element.getAttribute("aria-label") && !element.getAttribute("aria-labelledby")).map((element) => element.name || element.type)`
	);
	assert.deepEqual(
		unlabeled,
		[],
		"Checkout controls require accessible labels"
	);
	await cdp.call("Accessibility.enable", {}, mobile);
	const tree = await cdp.call("Accessibility.getFullAXTree", {}, mobile);
	const names = tree.nodes
		.filter((node) => !node.ignored)
		.map((node) => node.name?.value)
		.filter(Boolean);
	for (const name of [
		"Nombre",
		"Apellidos",
		"Correo electrónico",
		"Teléfono",
		"Dirección",
		"Código postal",
		"Localidad",
		"Provincia",
		"Continuar al pago",
	]) {
		assert.ok(names.includes(name), `Missing accessible name: ${name}`);
	}

	await cdp.call("Page.bringToFront", {}, mobile);
	await cdp.evaluate(
		mobile,
		'document.querySelector("input[name=firstName]").focus()'
	);
	const reached = [];
	for (let i = 0; i < 10; i++) {
		await cdp.call(
			"Input.dispatchKeyEvent",
			{ type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 },
			mobile
		);
		await cdp.call(
			"Input.dispatchKeyEvent",
			{ type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 },
			mobile
		);
		if (i === 0) {
			const focusStyle = await cdp.evaluate(
				mobile,
				`(() => { const style = getComputedStyle(document.activeElement); return { outline: style.outlineStyle, width: style.outlineWidth, shadow: style.boxShadow }; })()`
			);
			assert.ok(
				(focusStyle.outline !== "none" && parseFloat(focusStyle.width) > 0) ||
					focusStyle.shadow !== "none",
				"Keyboard focus must remain visible"
			);
		}
		reached.push(
			await cdp.evaluate(
				mobile,
				"document.activeElement?.getAttribute('name') ?? ''"
			)
		);
	}
	for (const name of [
		"lastName",
		"email",
		"phone",
		"addressLine1",
		"postalCode",
		"city",
		"province",
	])
		assert.ok(reached.includes(name), `Keyboard navigation skipped ${name}`);

	await setInput(mobile, "postalCode", "07001");
	await waitFor(
		mobile,
		'document.querySelector("input[name=postalCode]")?.getAttribute("aria-invalid") === "true"'
	);
	const postalError = await cdp.evaluate(
		mobile,
		`(() => { const input = document.querySelector('input[name="postalCode"]'); const error = document.getElementById(input.getAttribute('aria-describedby')); return { text: error?.textContent, role: error?.getAttribute('role') }; })()`
	);
	assert.equal(postalError.role, "status");
	assert.match(postalError.text, /España peninsular/);
	await setInput(mobile, "postalCode", "28001");
	await waitFor(
		mobile,
		'document.body && document.body.innerText.includes("No hemos podido calcular el envío")'
	);
	assert.equal(
		await cdp.evaluate(
			mobile,
			'document.querySelector("form button[type=submit]").disabled'
		),
		true
	);
	await cdp.evaluate(
		mobile,
		'localStorage.setItem("browser_test_quote_fail", "0"); Array.from(document.querySelectorAll("button")).find((button) => button.textContent.includes("Volver a calcular")).click()'
	);
	await waitFor(
		mobile,
		'document.querySelector("form button[type=submit]") && !document.querySelector("form button[type=submit]").disabled'
	);
	const buttonContrast = await cdp.evaluate(
		mobile,
		`(() => {
		const style = getComputedStyle(document.querySelector('form button[type="submit"]'));
		const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1; const ctx = canvas.getContext('2d');
		const read = (color) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = color; ctx.fillRect(0, 0, 1, 1); return Array.from(ctx.getImageData(0, 0, 1, 1).data).slice(0, 3).map((value) => { const c = value / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); };
		const luminance = (rgb) => 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
		const a = luminance(read(style.color)), b = luminance(read(style.backgroundColor));
		return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
	})()`
	);
	assert.ok(
		buttonContrast >= 4.5,
		`Checkout button contrast is too low: ${buttonContrast}`
	);
	await fillForm(mobile);
	await setInput(mobile, "discountCode", "INVALID");
	await cdp.evaluate(mobile, 'document.querySelector("form").requestSubmit()');
	await waitFor(
		mobile,
		'document.querySelector("[role=alert]")?.textContent.includes("código de descuento")'
	);
	assert.equal(
		await cdp.evaluate(
			mobile,
			'localStorage.getItem("maayan_checkout_attempt_v1")'
		),
		null,
		"A definitive discount rejection should not lock the cart"
	);

	const recovery = await newPage(context.browserContextId);
	await cdp.call(
		"Emulation.setDeviceMetricsOverride",
		{ width: 320, height: 800, deviceScaleFactor: 1, mobile: true },
		recovery
	);
	await navigate(recovery, "/checkout/recover");
	await waitFor(recovery, 'document.querySelector("form input[name=email]")');
	const recoveryDimensions = await cdp.evaluate(
		recovery,
		`({ viewport: document.documentElement.clientWidth, content: document.documentElement.scrollWidth })`
	);
	assert.ok(
		recoveryDimensions.content <= recoveryDimensions.viewport,
		`Recovery page overflows: ${JSON.stringify(recoveryDimensions)}`
	);
	const emailLabel = await cdp.evaluate(
		recovery,
		`Array.from(document.querySelector('input[name="email"]').labels ?? []).map((label) => label.textContent.trim())`
	);
	assert.ok(
		emailLabel.includes("Correo electrónico"),
		"Recovery email requires an accessible label"
	);
	await setInput(recovery, "email", "ana@example.test");
	await cdp.evaluate(
		recovery,
		'localStorage.setItem("browser_test_email_fail", "1"); document.querySelector("form").requestSubmit()'
	);
	await waitFor(
		recovery,
		'document.querySelector("[role=alert]")?.textContent.includes("No se puede solicitar")'
	);
	await cdp.evaluate(
		recovery,
		'localStorage.setItem("browser_test_email_fail", "0"); document.querySelector("form").requestSubmit()'
	);
	await waitFor(
		recovery,
		'document.querySelector("[role=status]")?.textContent.includes("revisa tu correo")'
	);

	const cart = await newPage(context.browserContextId);
	await cdp.call(
		"Emulation.setDeviceMetricsOverride",
		{ width: 320, height: 800, deviceScaleFactor: 1, mobile: true },
		cart
	);
	await navigate(cart, "/cart");
	await waitFor(
		cart,
		`document.querySelector('button[aria-label="Eliminar artículo"]')`
	);
	const cartDimensions = await cdp.evaluate(
		cart,
		`({ viewport: document.documentElement.clientWidth, content: document.documentElement.scrollWidth, targets: Object.fromEntries(["Eliminar artículo", "Disminuir cantidad", "Aumentar cantidad"].map((name) => { const box = document.querySelector('button[aria-label="' + name + '"]').getBoundingClientRect(); return [name, { width: box.width, height: box.height }]; })) })`
	);
	assert.ok(
		cartDimensions.content <= cartDimensions.viewport,
		`Cart page overflows: ${JSON.stringify(cartDimensions)}`
	);
	for (const [name, target] of Object.entries(cartDimensions.targets)) {
		assert.ok(
			target.width >= 24 && target.height >= 24,
			`Cart target ${name} is too small: ${JSON.stringify(target)}`
		);
	}
	await cdp.call("Target.disposeBrowserContext", {
		browserContextId: context.browserContextId,
	});
}

async function testLocalStorefront() {
	if (!existingOrigin)
		throw new Error(
			"Storefront checks require an explicitly selected local development server"
		);
	const context = await cdp.call("Target.createBrowserContext");
	const page = await newPage(context.browserContextId);
	await cdp.call("Page.navigate", { url: `${origin}/products/origen` }, page);
	await waitFor(
		page,
		'document.querySelector("#origen") && Array.from(document.querySelectorAll("button")).some((button) => button.textContent.includes("Añadir al carrito") && !button.disabled)'
	);
	const provisionalDisplayed = await cdp.evaluate(
		page,
		`Array.from(document.images).some((image) => { try { return new URL(image.currentSrc || image.src).pathname === "/images/bible-navy-leather.png"; } catch { return false; } })`
	);
	assert.equal(
		provisionalDisplayed,
		false,
		"The known provisional product photo must not be presented as the real edition"
	);
	const hasCarousel = await cdp.evaluate(
		page,
		'Boolean(document.querySelector(\'[aria-roledescription="carrusel"] button[aria-label="Imagen siguiente"]\'))'
	);
	if (hasCarousel) {
		await cdp.call(
			"Emulation.setDeviceMetricsOverride",
			{ width: 375, height: 812, deviceScaleFactor: 1, mobile: true },
			page
		);
		await waitForImage(page, '[aria-roledescription="carrusel"] img');
		const firstImage = await cdp.evaluate(
			page,
			'document.querySelector(\'[aria-roledescription="carrusel"] img\').getAttribute("src")'
		);
		await cdp.evaluate(
			page,
			"document.querySelector('button[aria-label=\"Imagen siguiente\"]').click()"
		);
		await waitFor(
			page,
			`document.querySelector('[aria-roledescription="carrusel"] img')?.getAttribute("src") !== ${JSON.stringify(firstImage)}`
		);
		await waitForImage(page, '[aria-roledescription="carrusel"] img');
		assert.match(
			await cdp.evaluate(
				page,
				'document.querySelector(\'[aria-roledescription="carrusel"] [aria-live="polite"]\')?.textContent'
			),
			/^Imagen 2 de \d+$/
		);
		await cdp.evaluate(
			page,
			"document.querySelector('button[aria-label=\"Imagen anterior\"]').click()"
		);
		await waitFor(
			page,
			`document.querySelector('[aria-roledescription="carrusel"] img')?.getAttribute("src") === ${JSON.stringify(firstImage)}`
		);
		const carouselDimensions = await cdp.evaluate(
			page,
			`(() => {
				const carousel = document.querySelector('[aria-roledescription="carrusel"]');
				const image = carousel.querySelector('img').getBoundingClientRect();
				const next = carousel.querySelector('button[aria-label="Imagen siguiente"]').getBoundingClientRect();
				return { imageWidth: image.width, viewport: innerWidth, content: document.documentElement.scrollWidth, buttonWidth: next.width, buttonHeight: next.height };
			})()`
		);
		assert.ok(carouselDimensions.imageWidth > 0);
		assert.ok(carouselDimensions.content <= carouselDimensions.viewport);
		assert.ok(
			carouselDimensions.buttonWidth >= 40 &&
				carouselDimensions.buttonHeight >= 40
		);
		await cdp.call("Emulation.clearDeviceMetricsOverride", {}, page);
	}
	await cdp.evaluate(
		page,
		'Array.from(document.querySelectorAll("button")).find((button) => button.textContent.includes("Añadir al carrito")).click()'
	);
	await waitFor(
		page,
		'document.querySelector(\'[role="dialog"][aria-label="Carrito de compras"]\')'
	);
	if (hasCarousel) {
		await waitForImage(
			page,
			'[role="dialog"][aria-label="Carrito de compras"] img'
		);
		await assertImageFillsFrame(
			page,
			'[role="dialog"][aria-label="Carrito de compras"] img'
		);
		const image = await cdp.evaluate(
			page,
			'document.querySelector(\'[role="dialog"][aria-label="Carrito de compras"] img\').getAttribute("src")'
		);
		assert.notEqual(image, "/placeholder.svg");
	}
	const cart = await cdp.evaluate(
		page,
		'JSON.parse(localStorage.getItem("maayan_cart_v2"))'
	);
	assert.equal(cart.length, 1);
	assert.equal(cart[0].product.slug, "origen");
	assert.equal(cart[0].quantity, 1);
	if (hasCarousel) {
		const image = await cdp.evaluate(
			page,
			'document.querySelector(\'[role="dialog"][aria-label="Carrito de compras"] img\').getAttribute("src")'
		);
		assert.equal(decodeURIComponent(image), cart[0].product.image_paths[0]);
		await cdp.call("Page.navigate", { url: `${origin}/cart` }, page);
		await waitFor(page, "document.querySelector('img[alt=\"Origen\"]')");
		await waitForImage(page, 'img[alt="Origen"]');
		await assertImageFillsFrame(page, 'img[alt="Origen"]');
		assert.equal(
			decodeURIComponent(
				await cdp.evaluate(
					page,
					'document.querySelector(\'img[alt="Origen"]\').getAttribute("src")'
				)
			),
			cart[0].product.image_paths[0]
		);
	}
	await cdp.call("Page.navigate", { url: `${origin}/waitlist` }, page);
	await waitFor(
		page,
		'document.body && document.body.innerText.includes("La lista de espera ha cerrado")'
	);
	assert.equal(
		await cdp.evaluate(page, 'document.querySelector("form")'),
		null
	);
	await cdp.call("Target.disposeBrowserContext", {
		browserContextId: context.browserContextId,
	});
}

try {
	if (!existingOrigin) {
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
	await testMobileCheckout();
	if (process.env.CHECKOUT_BROWSER_TEST_STOREFRONT === "1")
		await testLocalStorefront();
	console.log(
		`PASS: Two tabs reuse one attempt; recovery requires confirmation; mobile layouts, labels, keyboard focus, button contrast, touch targets and shipping and discount errors were checked. Browser checkout APIs were mocked.${process.env.CHECKOUT_BROWSER_TEST_STOREFRONT === "1" ? " Storefront data came from local Supabase." : ""}`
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
