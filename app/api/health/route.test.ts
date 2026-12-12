import { afterEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/health/route";

afterEach(() => vi.restoreAllMocks());

describe("health endpoint", () => {
	it("returns a fixed liveness response", async () => {
		const response = await GET();

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ status: "ok" });
	});

	it("disables response caching", async () => {
		const response = await GET();

		expect(response.headers.get("Cache-Control")).toBe("no-store");
	});

	it("does not make external fetch calls", async () => {
		const fetchSpy = vi.spyOn(globalThis, "fetch");

		await GET();

		expect(fetchSpy).not.toHaveBeenCalled();
	});
});
