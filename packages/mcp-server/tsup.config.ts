import { defineConfig } from "tsup";

// Bundles the server AND the private shared package into one file, so `npx chaosbridge-mcp` works.
export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  platform: "node",
  target: "node20",
  clean: true,
  noExternal: ["@chaosbridge/shared"],
});
