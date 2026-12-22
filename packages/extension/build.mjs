// Builds the extension into dist/. Run with: npm run build -w @chaosbridge/extension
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
const outDir = path.join(projectRoot, "dist");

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
    build: {
      outDir,
      emptyOutDir: false,
      target: "chrome116",
      minify: false, // readable output makes debugging in chrome://extensions easier
      lib: {
        entry: path.join(projectRoot, "src", `${scriptName}.ts`),
        name: `chaosbridge_${scriptName}`,
        formats: ["iife"],
        fileName: () => `${scriptName}.js`,
      },
    },
  });
}
console.log("Extension built into", outDir);
