/**
 * What every spec gets without asking: the language of its project, and the rule that a
 * spec which left an error behind has failed (DEMO_PLAN 8.7: `__los.errors` is empty at the
 * end of every spec).
 */
import { expect as baseExpect, test as base } from "@playwright/test";
import { errorsSoFar, type Lang, watch } from "./driver";

export interface LosOptions {
  /** Set per project in playwright.config.ts: every spec runs once in each language. */
  lang: Lang;
}

export interface ErrorNet {
  /**
   * Declares errors this spec causes on purpose. Anything else still fails it. Without a
   * pattern nothing is forgiven.
   */
  expect(pattern: RegExp): void;
  /** Everything caught so far, forgiven or not: console, uncaught, and `__los.errors`. */
  all(): Promise<string[]>;
}

export const test = base.extend<LosOptions & { errorNet: ErrorNet }>({
  lang: ["en", { option: true }],

  // The browser speaks the project's language too, so a page opened with no `lang=` at all
  // shows what a player with that browser gets.
  locale: async ({ lang }, use) => {
    await use(lang === "ru" ? "ru-RU" : "en-US");
  },

  errorNet: [
    async ({ page }, use, testInfo) => {
      watch(page);
      const forgiven: RegExp[] = [];
      await use({
        expect: (pattern) => void forgiven.push(pattern),
        all: () => errorsSoFar(page),
      });
      const left = (await errorsSoFar(page)).filter((line) => !forgiven.some((pattern) => pattern.test(line)));
      if (left.length === 0) return;
      await testInfo.attach("page-errors", { body: left.join("\n"), contentType: "text/plain" });
      // A spec that already failed keeps its own reason; the errors are attached beside it.
      if (testInfo.status !== testInfo.expectedStatus) return;
      throw new Error(`the page reported ${left.length} error(s):\n  ${left.join("\n  ")}`);
    },
    { auto: true },
  ],
});

/**
 * The engine's cold start is waited for by the driver, with its own budget. What a spec
 * itself expects is the screen answering a press, and that takes a second, not two minutes:
 * a broken build should say so quickly.
 */
export const expect = baseExpect.configure({ timeout: 30_000 });
