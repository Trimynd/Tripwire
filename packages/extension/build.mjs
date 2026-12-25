// Builds the extension into dist/. Run with: npm run build -w @tripwire/extension
// Two kinds of output:
//  1. The side panel: a normal React app (index.html + assets).
//  2. background.js, content.js, injected.js: each a single self-contained script (IIFE),
//     because Chrome loads them as plain scripts, not as modules with imports.
import { build } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));
// The automated test builds a second copy of the extension on another port, so it can run next to your real setup.
const outDir = path.join(projectRoot, process.env.TRIPWIRE_OUT_DIR ?? "dist");
const bridgePort = process.env.TRIPWIRE_PORT ?? "43110";

await build({
  root: path.join(projectRoot, "src", "sidepanel"),
  publicDir: path.join(projectRoot, "public"), // copies manifest.json into dist/
  base: "./",
  logLevel: "warn",
  plugins: [react(), tailwindcss()],
  build: { outDir, emptyOutDir: true, target: "chrome116" },
});

for (const scriptName of ["background", "content", "injected"]) {
  await build({
    configFile: false,
    logLevel: "warn",
    define: { __TRIPWIRE_PORT__: JSON.stringify(bridgePort) },
    build: {
      outDir,
      emptyOutDir: false,
      target: "chrome116",
      minify: false, // readable output makes debugging in chrome://extensions easier
      lib: {
        entry: path.join(projectRoot, "src", `${scriptName}.ts`),
        name: `tripwire_${scriptName}`,
        formats: ["iife"],
        fileName: () => `${scriptName}.js`,
      },
    },
  });
}
console.log("Extension built into", outDir);
