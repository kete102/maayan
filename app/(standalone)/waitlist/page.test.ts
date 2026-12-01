import { describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: vi.fn() }));
vi.mock("@/lib/storefront", () => ({ isStorefrontOpen: vi.fn() }));
import WaitlistPage from "@/app/(standalone)/waitlist/page";
import { WaitlistFormPage } from "@/components/waitlist/waitlist-form-page";
import { isStorefrontOpen } from "@/lib/storefront";

describe("waitlist page state", () => {
	it("shows the existing form before sales open", async () => {
		vi.mocked(isStorefrontOpen).mockReturnValue(false);
		expect((await WaitlistPage()).type).toBe(WaitlistFormPage);
	});
	it("replaces the form with a closed message after sales open", async () => {
		vi.mocked(isStorefrontOpen).mockReturnValue(true);
		const page = await WaitlistPage();
		expect(page.type).toBe("section");
		expect(page.props.children[0].props.children).toBe(
			"La lista de espera ha cerrado"
		);
	});
});
