import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    setupFiles: ["__tests__/setup.ts"],
    testTimeout: 30000, // Tavily calls can take a few seconds
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
    },
  },
});
