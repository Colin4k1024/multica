import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    setupFiles: ["@multica/vitest-setup/web-storage", "./test/brand-setup.ts"],
    include: ["**/*.test.{ts,tsx}"],
    passWithNoTests: true,
  },
});
