import { defineConfig } from "vitest/config";

/** The TypeScript core against the games the Python engine recorded: `npm run parity`. */
export default defineConfig({
  test: { include: ["tests/parity/**/*.test.ts"], environment: "node", reporters: ["default"], testTimeout: 60_000 },
});
