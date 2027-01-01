// The store frames (DEMO_PLAN 5.4, 8.7):
//
//   npm run shot:store [-- --no-build] [-- --out <dir>]
//
// writes six frames per language, 1920x1080, into `<dir>/<lang>/<n>-<name>.png` (default
// `store-frames/`): the title with the printout, generation 1 with Alpha Centauri's dossier,
// a transmission in flight, the first reply, launch light with the fleet drawn twice, and
// the end card.
//
// Every frame is a state of the game, not a staged picture: the title as it opens, the
// engine replaying the scenario's recorded line of play to the start of a generation
// (`demo=1&gen=<n>`), a star selected, and for the end card the last hand-over pressed
// through the interface. A hint or a notice on screen is dismissed by its own control. Which generation shows a transmission in flight, the first reply or
// a launch is not written down here: it is found by reading the engine's state at each
// generation of that line of play, so a new seed moves the frames with it.
//
// Before a frame is written the page must show what the frame is named for (the caption of
// the fleet, the reply in the engine's state, the end card), and must have reported no
// error. The exit code is 0 only when all twelve frames were written at the right size.
import { openSync, readSync, closeSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { chromium } from "@playwright/test";
import {
  atRest,
  byId,
  dismissHints,
  dismissToast,
  errorsSoFar,
  handOver,
  open,
  phase,
  selectStar,
  state,
  where,
} from "./e2e/driver.ts";
import { build, serve } from "./shot.mjs";

const LANGUAGES = ["en", "ru"];
const SIZE = { width: 1920, height: 1080 };
const FIRST_STAR = "Alpha Centauri";
const LAST_GENERATION = 12;
/** Pages open at once; each one boots its own engine. */
const AT_ONCE = Number(process.env.LOS_WORKERS ?? 4);

function parseArgs(argv) {
  const args = { build: true, out: "store-frames" };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--no-build") args.build = false;
    else if (argv[i] === "--out" && argv[i + 1] !== undefined) args.out = argv[(i += 1)];
    else throw new Error(`unknown argument ${argv[i]}`);
  }
  return args;
}

/** Runs `jobs` (functions returning promises) with at most `limit` running. */
async function pooled(jobs, limit) {
  const results = new Array(jobs.length);
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const index = next;
      next += 1;
      results[index] = await jobs[index]();
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, jobs.length)) }, worker));
  return results;
}

async function withPage(browser, baseURL, lang, run) {
  const context = await browser.newContext({
    baseURL,
    viewport: SIZE,
    deviceScaleFactor: 1,
    locale: lang === "ru" ? "ru-RU" : "en-US",
    // A service worker would answer from a cache this frame did not fill; a frame wants the build.
    serviceWorkers: "block",
  });
  try {
    return await run(await context.newPage());
  } finally {
    await context.close();
  }
}

const shown = (page, selector) => page.locator(selector).first().waitFor({ state: "visible", timeout: 30_000 });
/** On the page, though perhaps folded down to its mark (a ribbon caption beside a nearer date). */
const present = (page, selector) => page.locator(selector).first().waitFor({ state: "attached", timeout: 30_000 });
const named = (testid, attribute, name) => `[data-testid="${testid}"][${attribute}=${JSON.stringify(name)}]`;

/**
 * Reads the engine's state at the start of every generation of the reference line of play
 * and finds the three moments whose generation the scenario decides.
 */
async function scout(browser, baseURL) {
  const generations = Array.from({ length: LAST_GENERATION }, (_, i) => i + 1);
  const views = await pooled(
    generations.map((generation) => () =>
      withPage(browser, baseURL, "en", async (page) => {
        await open(page, `demo=1&gen=${generation}`, "en");
        await phase(page, "main");
        const view = await state(page);
        const errors = await errorsSoFar(page);
        if (errors.length > 0) throw new Error(`gen=${generation}: ${errors.join(" | ")}`);
        if (view.demo?.scenario === undefined) throw new Error("the engine did not start the demo scenario: `demo` is null");
        if (view.generation !== generation) {
          throw new Error(`gen=${generation} gave generation ${view.generation}: the reference line of play does not reach it`);
        }
        return view;
      }),
    ),
    AT_ONCE,
  );

  const first = (label, pick) => {
    for (const view of views) {
      const star = pick(view);
      if (star) return { generation: view.generation, star };
    }
    throw new Error(`the reference line of play never shows ${label} in generations 1-${LAST_GENERATION}`);
  };

  // Launch light: the generation in which a fleet is first listed, and of those the fleet
  // with the farthest still to go, so that where it was seen and where it must be now are
  // two different places on the map.
  let launchLight = null;
  let listed = new Set();
  for (const view of views) {
    for (const threat of view.threats) {
      if (listed.has(threat.source)) continue;
      const farthest = launchLight === null || (threat.inferred_distance_ly ?? 0) > launchLight.inferredLy;
      if (farthest) {
        launchLight = { generation: view.generation, star: threat.source, inferredLy: threat.inferred_distance_ly ?? 0 };
      }
    }
    listed = new Set(view.threats.map((threat) => threat.source));
  }
  if (launchLight === null) {
    throw new Error(`the reference line of play never lists a threat in generations 1-${LAST_GENERATION}`);
  }

  return {
    // A transmission that has outlived its sender: sent in an earlier generation, not yet arrived.
    inFlight: first("a transmission in flight after a hand-over", (view) =>
      view.systems.find((s) => s.messages_sent.some((m) => m.fate === "in_flight" && m.arrival_gen > view.generation && m.generation < view.generation))?.name,
    ),
    firstReply: first("a reply", (view) => view.systems.find((s) => s.responses.length > 0)?.name),
    launchLight,
  };
}

function frames(moments) {
  const { inFlight, firstReply, launchLight } = moments;
  // The star is selected on the page, as a player selects it, not in the address: `select=`
  // is checked against the list of generation 1, before the replay, and a star first listed
  // later would be reported as unknown.
  const at = (generation) => `demo=1&gen=${generation}`;
  return [
    {
      name: "1-title",
      query: "",
      // The title as a player first meets it: the printout, and the way into the demo.
      async arrive(page) {
        await phase(page, "start");
        await shown(page, '[data-testid="start-demo"]');
      },
    },
    {
      name: "2-first-star",
      query: at(1),
      async arrive(page) {
        await phase(page, "main");
        await selectStar(page, FIRST_STAR);
        await shown(page, named("region-dossier", "data-system", FIRST_STAR));
        await shown(page, '[data-testid="dossier-observed-year"]');
        if ((await state(page)).generation !== 1) throw new Error("not generation 1");
      },
    },
    {
      name: "3-in-flight",
      query: at(inFlight.generation),
      async arrive(page) {
        await phase(page, "main");
        await selectStar(page, inFlight.star);
        await shown(page, named("region-dossier", "data-system", inFlight.star));
        await present(page, `${named("ribbon-item", "data-system", inFlight.star)}[data-kind="message"]`);
      },
    },
    {
      name: "4-first-reply",
      query: at(firstReply.generation),
      async arrive(page) {
        await phase(page, "main");
        await selectStar(page, firstReply.star);
        await shown(page, named("region-dossier", "data-system", firstReply.star));
        const replied = (await state(page)).systems.find((s) => s.name === firstReply.star);
        if (!replied || replied.responses.length === 0) throw new Error(`${firstReply.star} has not replied in this state`);
      },
    },
    {
      name: "5-launch-light",
      query: at(launchLight.generation),
      async arrive(page) {
        await phase(page, "main");
        const seen = named("fleet-seen", "data-source", launchLight.star);
        const inferred = named("fleet-inferred", "data-source", launchLight.star);
        // The fleet drawn twice, both captions on screen: where its launch was seen, and
        // where it must be now. The star it left is selected, so the dossier tells the same
        // story; if that selection costs a caption its place, the frame is taken without it
        // and says so.
        await selectStar(page, launchLight.star);
        await shown(page, seen);
        const both = await page
          .locator(inferred)
          .first()
          .waitFor({ state: "visible", timeout: 5_000 })
          .then(
            () => true,
            () => false,
          );
        if (both) return null;
        const dossier = page.locator(named("region-dossier", "data-system", launchLight.star));
        for (let presses = 0; presses < 3 && (await dossier.count()) > 0; presses += 1) {
          await page.keyboard.press("Escape");
          await atRest(page);
        }
        await shown(page, seen);
        await shown(page, inferred);
        return `taken with no star selected: with ${launchLight.star} selected its fleet-inferred caption is not drawn`;
      },
    },
    {
      name: "6-end-card",
      query: `demo=1&gen=${LAST_GENERATION}`,
      // The last hand-over is pressed, as a player presses it.
      async arrive(page) {
        await phase(page, "main");
        const handed = await handOver(page);
        if (!handed.ended) throw new Error(`handing over generation ${handed.from} did not end the demo`);
        await shown(page, '[data-testid="end-card"]');
        if ((await byId(page, "end-card-item").count()) === 0) throw new Error("the end card lists nothing");
      },
    },
  ];
}

/** Width and height from the PNG header, so "1920x1080" is read off the file itself. */
function pngSize(path) {
  const header = Buffer.alloc(24);
  const file = openSync(path, "r");
  try {
    readSync(file, header, 0, 24, 0);
  } finally {
    closeSync(file);
  }
  return { width: header.readUInt32BE(16), height: header.readUInt32BE(20) };
}

async function capture(browser, baseURL, lang, frame, out) {
  return withPage(browser, baseURL, lang, async (page) => {
    try {
      await open(page, frame.query, lang);
      const note = (await frame.arrive(page)) ?? null;
      // A first-time hint or a notice belongs to the minute it appears in, not to a still:
      // each is read away with its own press.
      await dismissHints(page);
      await dismissToast(page);
      await atRest(page);
      const shownLang = await page.locator("#app").getAttribute("data-lang");
      if (shownLang !== lang) throw new Error(`the page is in "${shownLang}", not "${lang}"`);
      const errors = await errorsSoFar(page);
      if (errors.length > 0) throw new Error(`the page reported: ${errors.join(" | ")}`);
      mkdirSync(dirname(out), { recursive: true });
      await page.screenshot({ path: out, type: "png" });
      const size = pngSize(out);
      if (size.width !== SIZE.width || size.height !== SIZE.height) {
        throw new Error(`${out} is ${size.width}x${size.height}`);
      }
      const view = await page.evaluate(() => window.__los.state());
      const info = await page.evaluate(() => window.__los.info());
      return {
        ok: true,
        out,
        ...(note ? { note } : {}),
        generation: view?.generation ?? null,
        year: view?.year ?? null,
        drawCalls: info.drawCalls,
        frameMs: info.frameMs,
        engineReadyMs: info.engineReadyMs,
      };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      return { ok: false, out, reason: `${reason} ${await where(page)}` };
    }
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.build) build();
  const server = await serve();
  const browser = await chromium.launch();
  try {
    const moments = await scout(browser, server.url);
    console.log(JSON.stringify({ moments }));
    const jobs = [];
    for (const lang of LANGUAGES) {
      for (const frame of frames(moments)) {
        const out = resolve(args.out, lang, `${frame.name}.png`);
        jobs.push(() => capture(browser, server.url, lang, frame, out));
      }
    }
    const results = await pooled(jobs, AT_ONCE);
    for (const result of results) console.log(JSON.stringify(result));
    const failed = results.filter((result) => !result.ok);
    for (const result of results) if (result.ok && result.note) console.error(`shot:store: note: ${result.out}: ${result.note}`);
    console.log(`shot:store: ${results.length - failed.length} of ${results.length} frames written to ${resolve(args.out)}`);
    for (const failure of failed) console.error(`shot:store: ${failure.out}: ${failure.reason}`);
    return failed.length === 0 ? 0 : 1;
  } finally {
    await browser.close();
    await server.close();
  }
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(`shot:store: ${error instanceof Error ? error.message : error}`);
    process.exit(2);
  },
);
