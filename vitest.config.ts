import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Tests import "@chaosbridge/shared" straight from its source so you do not need to build first.
export default defineConfig({
  resolve: {
    alias: {
      "@chaosbridge/shared": fileURLToPath(new URL("./packages/shared/src/index.ts", import.meta.url)),
    },
  },
  test: {
    include: ["packages/*/test/**/*.test.ts"],
    environment: "node",
  },
});
