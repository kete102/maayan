import "server-only";

import { SendcloudError } from "@/errors/sendcloud";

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

	let response: Response;

	try {
		response = await fetch(`${BASE_URL}${path}`, {
			...options,
			headers,
			cache: "no-store",
			signal: AbortSignal.timeout(10_000),
		});
	} catch (error) {
		throw new SendcloudError("Failed to connect to Sendcloud", undefined, {
			cause: error,
		});
	}

	if (!response.ok) {
		throw new SendcloudError("Sendcloud API request failed", response.status);
	}

	try {
		return await response.json();
	} catch (error) {
		throw new SendcloudError(
			"Invalid Sendcloud API response",
			response.status,
			{ cause: error }
		);
	}
}
