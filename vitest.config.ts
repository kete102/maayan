import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
	resolve: {
		alias: {
			"@": fileURLToPath(new URL(".", import.meta.url)),
			"server-only": fileURLToPath(
				new URL("./tests/mocks/server-only.ts", import.meta.url)
			),
		},
	},
	test: {
		environment: "node",
		include: ["**/*.test.{ts,tsx}"],
		clearMocks: true,
		restoreMocks: true,
		coverage: {
			provider: "v8",
			reporter: ["text", "html", "lcov"],
			include: [
				"errors/**/*.ts",
				"lib/**/*.ts",
				"services/**/*.ts",
				"schemas/**/*.ts",
			],
			exclude: ["**/*.test.ts", "**/*.d.ts"],
		},
	},
});
