import "server-only";

const BASE_URL = "https://panel.sendcloud.sc/api/v3";

function getAuthorization(): string {
	const apiKey = process.env.SENDCLOUD_API_KEY;
	const apiSecret = process.env.SENDCLOUD_API_SECRET;

	if (!apiKey || !apiSecret) {
		throw new Error("Missing Sendcloud credentials");
	}

	const credentials = Buffer.from(`${apiKey}:${apiSecret}`).toString("base64");

	return `Basic ${credentials}`;
}

export async function sendcloudRequest(
	path: string,
	options: RequestInit = {}
): Promise<unknown> {
	const headers = new Headers(options.headers);

	headers.set("Authorization", getAuthorization());
	headers.set("Content-Type", "application/json");
	headers.set("Accept", "application/json");

	const response = await fetch(`${BASE_URL}${path}`, {
		...options,
		headers,
		cache: "no-store",
		signal: AbortSignal.timeout(10_000),
	});

	if (!response.ok) {
		throw new Error(`Sendcloud request failed: ${response.status}`);
	}

	return response.json();
}
