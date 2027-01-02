import { defineConfig } from "vitest/config";

const PARTS = 12;

/** The big comparison, shared out among processes: `npm run parity:many`. */
export default defineConfig({
  test: {
    reporters: ["dot"],
    projects: Array.from({ length: PARTS }, (_, part) => ({
      test: {
        name: `part ${part}`,
        include: ["tests/parity/many/*.test.ts"],
        environment: "node" as const,
        testTimeout: 120_000,
        env: { PART: String(part), PARTS: String(PARTS) },
      },
    })),
  },
});
