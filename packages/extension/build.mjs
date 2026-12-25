// Builds the Chrome extension into dist/. Load that folder in chrome://extensions with "Load unpacked".
// Each script becomes one self-contained file (IIFE = wrapped in a function, no imports at run time),
// because content scripts and the page script cannot load modules.
import { build } from "esbuild";
import { cpSync, rmSync } from "node:fs";

rmSync("dist", { recursive: true, force: true });

await build({
  entryPoints: {
    injected: "src/injected.ts",
    content: "src/content.ts",
    background: "src/background.ts",
    sidepanel: "src/sidepanel.ts",
  },
  bundle: true,
  format: "iife",
  target: "chrome116",
  outdir: "dist",
  logLevel: "info",
});

// manifest.json and sidepanel.html are copied as they are.
cpSync("public", "dist", { recursive: true });
