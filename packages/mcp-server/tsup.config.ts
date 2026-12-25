import { defineConfig } from "tsup";

// Bundles the server AND the private shared package into one file, so `npx tripwire-mcp` works.
export default defineConfig({
  entry: ["src/index.ts", "src/watch.ts"],
  format: ["esm"],
  platform: "node",
  target: "node20",
  clean: true,
  noExternal: ["@tripwire/shared"],
});
