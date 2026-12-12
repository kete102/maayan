import { build } from "esbuild";

await build({
	entryPoints: ["workers/demo.mjs"],
	bundle: true,
	platform: "node",
	target: "node24",
	outfile: "dist/workers/demo.js",
});
