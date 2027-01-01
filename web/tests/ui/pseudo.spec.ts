/**
 * L2, the browser half (DEMO_PLAN section 6): with `lang=xx` every visible text node with a
 * letter, not inside `[data-verbatim]`, is wrapped in the pseudo-locale's marks, on every
 * screen and sheet. A sentence that is not wrapped did not go through `t()`.
 *
 * Two things are left to the checks that own them: the captions the scene draws (the scene's
 * own spec), and engine sentences shown in English for want of a reference
 * (`[data-i18n-fallback]`, which the layout check counts).
 */
import { expect, type Page, test } from "@playwright/test";
import { atRest, byId, ended, loadFixture, newGame, open, preview, state } from "./helpers";

const SHEETS = ["technology", "journal", "programme", "saves", "settings", "glossary", "discoveries", "help"] as const;

/** Text and attributes on screen that carry a letter outside the pseudo-locale's marks. */
async function unwrapped(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const letter = /\p{L}/u;
    const found: string[] = [];
    const skipped = (el: Element | null): boolean => !el || el.closest("[data-verbatim], [data-i18n-fallback], .sky, script, style") !== null;
    const shown = (el: Element): boolean => {
      const style = getComputedStyle(el);
      return style.display !== "none" && el.getClientRects().length > 0;
    };
    // One pass in document order: a letter is fine only between an opening and a closing mark.
    let depth = 0;
    const walker = document.createTreeWalker(document.getElementById("app")!, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!parent || parent.closest("script, style, .sky") || !shown(parent)) continue;
      const exempt = skipped(parent);
      let bare = false;
      for (const char of node.textContent ?? "") {
        if (char === "⟦") depth += 1;
        else if (char === "⟧") depth = Math.max(0, depth - 1);
        else if (depth === 0 && !exempt && letter.test(char)) bare = true;
      }
      if (bare) found.push(`text: ${(node.textContent ?? "").trim().slice(0, 60)}`);
    }
    for (const el of document.querySelectorAll<HTMLElement>("#app [title], #app [aria-label], #app [placeholder]")) {
      if (skipped(el)) continue;
      for (const name of ["title", "aria-label", "placeholder"]) {
        const value = el.getAttribute(name);
        if (value && letter.test(value) && !(value.includes("⟦") && value.includes("⟧"))) found.push(`${name}: ${value.slice(0, 60)}`);
      }
    }
    return found;
  });
}

async function expectWrapped(page: Page, where: string): Promise<void> {
  expect(await unwrapped(page), `${where}: text that did not go through t()`).toEqual([]);
}

test("the title, its sheets, the 1977 opening and its composer", async ({ page }) => {
  await open(page, "lang=xx");
  await expectWrapped(page, "title");
  for (const sheet of ["help", "settings", "glossary"] as const) {
    await byId(page, `sheet-open-${sheet}`).click();
    await expect(byId(page, `sheet-${sheet}`)).toBeVisible();
    await expectWrapped(page, `title, sheet ${sheet}`);
    await page.keyboard.press("Escape");
  }
  await byId(page, "start-seed").fill("1");
  await byId(page, "start-new").click();
  await expect(page.locator("#app")).toHaveAttribute("data-phase", "opening");
  await expectWrapped(page, "opening");
  await byId(page, "action-wow_reply").click();
  await expectWrapped(page, "opening, composer");
  await page.locator('[data-testid="opening-option"][data-option="custom"]').click();
  await expectWrapped(page, "opening, own words");
  await page.keyboard.press("Escape");
  await byId(page, "action-wow_silent").click();
  await expect(byId(page, "opening-begin")).toBeVisible();
  await expectWrapped(page, "opening, the decision made");
});

test("the main screen, every sheet, the pickers, the handover, a hint and the end card", async ({ page }) => {
  await newGame(page, "xx");
  await expect(byId(page, "hint")).toBeVisible();
  await expectWrapped(page, "main, nothing selected");

  await page.keyboard.press("BracketRight");
  await atRest(page);
  await expectWrapped(page, "main, a star selected");
  await page.keyboard.press("Escape");

  for (const sheet of SHEETS) {
    await byId(page, `sheet-open-${sheet}`).click();
    await expect(byId(page, `sheet-${sheet}`)).toBeVisible();
    await expectWrapped(page, `sheet ${sheet}`);
    await page.keyboard.press("Escape");
  }
  await byId(page, "map-list").click();
  await expect(byId(page, "sheet-stars")).toBeVisible();
  await expectWrapped(page, "sheet stars");
  await page.keyboard.press("Escape");

  await byId(page, "action-send_message").click();
  await expect(byId(page, "dialog")).toBeVisible();
  await expectWrapped(page, "the star picker");
  await byId(page, "dialog-option").first().click();
  await expect(byId(page, "dialog-text")).toBeVisible();
  await expectWrapped(page, "the message");
  await page.keyboard.press("Escape");

  await byId(page, "action-advance_generation").click();
  await expect(byId(page, "dialog-confirm")).toBeVisible();
  await expectWrapped(page, "the handover");
  await page.keyboard.press("Escape");

  await loadFixture(page, "threat");
  await expectWrapped(page, "a fleet on its way");

  // Before the finished game: its final report asks the engine, which would answer with its own state.
  await preview(page, ended(await state(page)));
  await expect(byId(page, "end-card")).toBeVisible();
  await expectWrapped(page, "the end card");

  await loadFixture(page, "gameover");
  await expectWrapped(page, "a finished game");
});
