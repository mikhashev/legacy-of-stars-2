// Frames of every screen the interface has, in both languages, for judging the look by eye
// (DEMO_PLAN section 6, item 8). `npm run shot` takes what a URL can reach; this takes the
// rest: sheets, dialogs, the big events, the end card, a hint, a glossary term.
//
//   node tests/ui/frames.mjs --out <dir> [--views <dir>] [--only a,b] [--lang en,ru] [--no-build] [--w 1920 --h 1080]
//
// `--views` is a folder of ViewState JSON files (look.json, gen1.json, gen4.json, gen13.json,
// advance4.json) written by the engine. They are drawn through `__los.provider("ui").preview`,
// so a frame can show a moment whatever engine this build carries. Without it only the frames
// the build's own engine can reach are taken.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";
import { build, serve } from "../../scripts/shot.mjs";

function parse(argv) {
  const args = { out: null, views: null, only: null, langs: ["en", "ru"], build: true, w: 1920, h: 1080 };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const value = () => argv[(i += 1)];
    if (flag === "--out") args.out = value();
    else if (flag === "--views") args.views = value();
    else if (flag === "--only") args.only = value().split(",");
    else if (flag === "--lang") args.langs = value().split(",");
    else if (flag === "--no-build") args.build = false;
    else if (flag === "--w") args.w = Number(value());
    else if (flag === "--h") args.h = Number(value());
    else throw new Error(`unknown argument ${flag}`);
  }
  if (!args.out) throw new Error("--out <dir> is required");
  return args;
}

const testid = (id) => `[data-testid="${id}"]`;

async function atRest(page) {
  await page.waitForFunction(
    () =>
      new Promise((done) => {
        let calm = 0;
        const frame = () => {
          calm = window.__los.ready ? calm + 1 : 0;
          if (calm >= 3) done(true);
          else requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      }),
    undefined,
    { timeout: 180_000 },
  );
}

async function open(page, base, query) {
  await page.goto(`${base}?${query}&debug=1&mute=1`);
  await page.waitForFunction(() => window.__los !== undefined && document.getElementById("app")?.dataset.ready === "true", undefined, {
    timeout: 180_000,
  });
}

/** Each frame: a name, whether it needs a view file, and how to get there. */
function frames(views) {
  const view = (name) => views?.[name];
  const preview = async (page, name, options = {}) => {
    await page.evaluate(([state, opts]) => window.__los.provider("ui").preview(state, opts), [view(name), options]);
    await atRest(page);
  };
  const main = (name, options, then) => ({
    needs: name,
    hintsOff: options?.hintsOff ?? true,
    run: async (page, base, lang) => {
      await open(page, base, `lang=${lang}`);
      await preview(page, name, { select: options?.select ?? null, ...(options?.events ? { events: options.events } : {}) });
      if (then) await then(page);
    },
  });
  const sheet = (name, opener = `sheet-open-${name}`) =>
    main("look", {}, async (page) => {
      await page.click(testid(opener));
      await page.waitForSelector(testid(`sheet-${name}`));
    });
  return {
    title: { run: (page, base, lang) => open(page, base, `lang=${lang}`) },
    "title-help": {
      run: async (page, base, lang) => {
        await open(page, base, `lang=${lang}`);
        await page.click(testid("sheet-open-help"));
      },
    },
    opening: { run: (page, base, lang) => open(page, base, `seed=7&lang=${lang}`) },
    "opening-compose": {
      run: async (page, base, lang) => {
        await open(page, base, `seed=7&lang=${lang}`);
        await page.click(testid("action-wow_reply"));
      },
    },
    "opening-letter": {
      run: async (page, base, lang) => {
        await open(page, base, `seed=7&lang=${lang}`);
        await page.click(testid("action-wow_reply"));
        await page.click(`${testid("opening-option")}[data-option="standard"]`);
      },
    },
    "opening-result": {
      run: async (page, base, lang) => {
        await open(page, base, `seed=7&lang=${lang}`);
        await page.click(testid("action-wow_reply"));
        await page.click(`${testid("opening-option")}[data-option="standard"]`);
        await page.click(testid("opening-send"));
        await page.waitForSelector(testid("opening-begin"));
      },
    },
    "main-first": main("gen1", { hintsOff: false }),
    "main-first-star": main("gen1", { select: "Alpha Centauri", hintsOff: false }),
    "main-dossier": main("look", { select: "Alpha Centauri" }),
    "main-letter": main("look", { select: "Arcturus" }),
    "main-threat": main("look", { select: "Luyten 726-8" }),
    "main-programme": main("look", {}),
    "main-launch": main("gen4", { select: "Proxima Centauri" }),
    "sheet-technology": sheet("technology"),
    "sheet-journal": main("look", { events: view("advance4")?.events ?? [] }, async (page) => {
      const modal = page.locator(testid("event-continue"));
      while (await modal.count()) await modal.first().click();
      await page.click(testid("sheet-open-journal"));
    }),
    "sheet-programme": sheet("programme"),
    "sheet-stars": sheet("stars", "map-list"),
    "sheet-saves": sheet("saves"),
    "sheet-settings": sheet("settings"),
    "sheet-glossary": sheet("glossary"),
    "sheet-help": sheet("help"),
    "dialog-handover": main("look", {}, async (page) => {
      await page.click(testid("action-advance_generation"));
      await page.waitForSelector(testid("dialog"));
    }),
    "dialog-star": main("look", {}, async (page) => {
      await page.click(testid("action-send_message"));
      await page.waitForSelector(testid("dialog"));
    }),
    "dialog-message": main("look", { select: "Vega" }, async (page) => {
      await page.click(testid("action-send_message"));
      await page.waitForSelector(testid("dialog-text"));
    }),
    "event-launch": main("gen4", { events: (view("advance4")?.events ?? []).filter((event) => event.kind === "attack_warning") }),
    "event-first-reply": main("gen2", {
      events: (() => {
        // The first reply as the engine sends it: the words and, when it has one, their reference.
        const star = view("gen2")?.systems.find((s) => s.name === "Alpha Centauri");
        const ref = star?.response_refs?.[0];
        const data = { system: "Alpha Centauri", first: true, text: star?.responses[0] ?? "", ...(ref ?? {}) };
        return [{ kind: "response_received", text: "", generation: 2, data }];
      })(),
    }),
    "end-card": main("gen13", {}),
    term: main("look", { select: "Alpha Centauri" }, async (page) => {
      const term = page.locator(`${testid("region-dossier")} .term`).first();
      if (await term.count()) await term.focus();
    }),
  };
}

async function main() {
  const args = parse(process.argv.slice(2));
  const views = args.views
    ? Object.fromEntries(
        ["look", "gen1", "gen2", "gen4", "gen13", "advance4"]
          .filter((name) => existsSync(join(args.views, `${name}.json`)))
          .map((name) => [name, JSON.parse(readFileSync(join(args.views, `${name}.json`), "utf8"))]),
      )
    : null;
  if (args.build) build();
  mkdirSync(resolve(args.out), { recursive: true });
  const server = await serve();
  const browser = await chromium.launch();
  let failed = 0;
  try {
    for (const [name, frame] of Object.entries(frames(views))) {
      if (args.only && !args.only.includes(name)) continue;
      if (frame.needs && !views?.[frame.needs]) {
        console.log(`skip ${name}: needs ${frame.needs}.json from --views`);
        continue;
      }
      for (const lang of args.langs) {
        const context = await browser.newContext({
          viewport: { width: args.w, height: args.h },
          deviceScaleFactor: 1,
          serviceWorkers: "block",
        });
        if (frame.hintsOff) await context.addInitScript(() => window.localStorage.setItem("los.hintsOff", "1"));
        const page = await context.newPage();
        const out = join(resolve(args.out), `${name}-${lang}.png`);
        try {
          await frame.run(page, server.url, lang);
          await page.waitForTimeout(250);
          await page.screenshot({ path: out, type: "png" });
          const errors = await page.evaluate(() => [...window.__los.errors]);
          const fallbacks = await page.evaluate(() => document.querySelectorAll("[data-i18n-fallback]").length);
          console.log(`${out}${fallbacks ? `  (${fallbacks} engine text(s) without a reference)` : ""}`);
          if (errors.length > 0) {
            failed += 1;
            for (const error of errors) console.error(`  error: ${error}`);
          }
        } catch (error) {
          failed += 1;
          console.error(`FAILED ${name}-${lang}: ${error instanceof Error ? error.message.split("\n")[0] : error}`);
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
    await server.close();
  }
  return failed === 0 ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(`frames: ${error instanceof Error ? error.message : error}`);
    process.exit(2);
  },
);
