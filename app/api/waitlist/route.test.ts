import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/storefront", () => ({ isStorefrontOpen: vi.fn() }));
vi.mock("@/lib/check-rate-limit", () => ({ checkRateLimit: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ getSupabase: vi.fn() }));
vi.mock("@/lib/email/process-waitlist-email", () => ({
	processWaitlistEmail: vi.fn(),
}));
import { POST } from "@/app/api/waitlist/route";
import { isStorefrontOpen } from "@/lib/storefront";
import { checkRateLimit } from "@/lib/check-rate-limit";
import { getSupabase } from "@/lib/supabase/server";
import { processWaitlistEmail } from "@/lib/email/process-waitlist-email";

beforeEach(() => vi.mocked(checkRateLimit).mockResolvedValue(null));

describe("waitlist closing", () => {
	it("rejects new registrations after sales open without writing or sending email", async () => {
		vi.mocked(isStorefrontOpen).mockReturnValue(true);
		const response = await POST(
			new Request("http://localhost/api/waitlist", {
				method: "POST",
				body: "{}",
			})
		);
		expect(response.status).toBe(410);
		expect(response.headers.get("Cache-Control")).toBe("no-store");
		expect(checkRateLimit).not.toHaveBeenCalled();
		expect(getSupabase).not.toHaveBeenCalled();
		expect(processWaitlistEmail).not.toHaveBeenCalled();
	});
	it("keeps the existing validation active before sales open", async () => {
		vi.mocked(isStorefrontOpen).mockReturnValue(false);
		const response = await POST(
			new Request("http://localhost/api/waitlist", {
				method: "POST",
				body: "{",
			})
		);
		expect(response.status).toBe(400);
		expect(checkRateLimit).toHaveBeenCalledOnce();
		expect(getSupabase).not.toHaveBeenCalled();
	});
});
