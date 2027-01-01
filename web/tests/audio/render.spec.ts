/**
 * DEMO_PLAN 8.6, the measurable half: each cue and the room tone rendered through an
 * OfflineAudioContext in a production build, and the claims the layer makes about itself
 * checked on the samples. Whether any of it is pleasant is not tested here or anywhere.
 *
 * With LOS_AUDIO_OUT=<directory> the run also writes every render as a 16-bit WAV there,
 * with the measurements beside them, for someone to listen to. The directory must be outside
 * the repository: the game ships no audio file.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { CUES, ROOM_RMS_DB } from "../../src/audio/cues";
import { CEILING, KNEE } from "../../src/audio/limiter";
import { CUE_NAMES } from "../../src/audio/names";
import { SCENE_NAMES, type RenderName, type RenderReport } from "../../src/audio/offline";
import { type AudioProbe, render } from "./support";

/** -1 dBFS, the acceptance limit for any peak. */
const MINUS_1_DBFS = 10 ** (-1 / 20);

const OUT = process.env["LOS_AUDIO_OUT"];

test.describe.configure({ mode: "serial" });

let page: Page;
const reports = new Map<RenderName, RenderReport>();

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  // The renderer needs the page, not the engine: nothing here waits for Pyodide.
  await page.goto("/?debug=1");
  await page.waitForFunction(() => window.__los?.provider("audio") !== undefined);
  for (const name of [...CUE_NAMES, ...SCENE_NAMES]) reports.set(name, await render(page, name));
});

test.afterAll(async () => {
  await page.close();
});

const report = (name: RenderName): RenderReport => {
  const found = reports.get(name);
  if (!found) throw new Error(`no render of ${name}`);
  return found;
};

for (const name of CUE_NAMES) {
  test(`${name}: level, length and clean edges`, () => {
    const r = report(name);
    expect(r.rmsDb, "RMS above -60 dBFS").toBeGreaterThan(-60);
    expect(r.peak, "peak below -1 dBFS").toBeLessThan(MINUS_1_DBFS);
    expect(r.peak, "alone, a cue stays under the knee of the ceiling, which therefore does not touch it").toBeLessThan(KNEE);
    expect(r.duration, "audible length within the stated range").toBeGreaterThanOrEqual(CUES[name].audible[0]);
    expect(r.duration).toBeLessThanOrEqual(CUES[name].audible[1]);
    expect(r.firstSample, "starts from silence").toBe(0);
    expect(r.lastSample, "ends in silence").toBe(0);
    // A click is a step far beyond these: a source started or stopped outside silence
    // steps by a good part of the cue's peak in one sample.
    expect(r.openStep, "no click at the start").toBeLessThan(0.02);
    expect(r.closeStep, "no click at the end").toBeLessThan(0.005);
    expect(Math.abs(r.dc), "no offset").toBeLessThan(0.001);
  });
}

test("the room tone: quiet, continuous, within its stated level", () => {
  const r = report("room_tone");
  const settled = r.windows["settled"];
  expect(r.peak).toBeLessThan(MINUS_1_DBFS);
  expect(settled?.rmsDb).toBeGreaterThan(-60);
  expect(settled?.rmsDb).toBeGreaterThanOrEqual(ROOM_RMS_DB[0]);
  expect(settled?.rmsDb).toBeLessThanOrEqual(ROOM_RMS_DB[1]);
  expect(r.firstSample, "comes in from silence").toBe(0);
  expect(r.openStep).toBeLessThan(0.005);
  // Eight seconds were rendered; once in, it does not stop.
  expect(r.duration).toBeGreaterThan(7.5);
  // Far below every cue, so it is a floor and not a voice.
  for (const name of CUE_NAMES) expect(report(name).rmsDb - (settled?.rmsDb ?? 0), name).toBeGreaterThan(10);
});

test("with the volume at 0 every render is exactly silent", async () => {
  for (const name of [...CUE_NAMES, ...SCENE_NAMES]) {
    const silent = await render(page, name, { volume: 0 });
    expect(silent.peak, name).toBe(0);
    expect(silent.rms, name).toBe(0);
  }
});

test("a render is repeatable: the noise is seeded, nothing is drawn at random", async () => {
  // Not bit for bit: the browser's own arithmetic differs in the last digits between runs.
  for (const name of ["transmit", "handover", "room_tone"] as const) {
    const again = await render(page, name);
    expect(Math.abs(again.rms / report(name).rms - 1), name).toBeLessThan(1e-6);
    expect(Math.abs(again.peak / report(name).peak - 1), name).toBeLessThan(1e-6);
    expect(again.maxStepAt, name).toBe(report(name).maxStepAt);
  }
});

test("each cue has the spectrum its description asks for", () => {
  const above1k = (r: RenderReport): number => r.bands.from1kto4k + r.bands.above4k;
  // Arrival: one clean tone.
  expect(Math.abs(report("arrival").dominantHz - 659.26)).toBeLessThan(6);
  expect(report("arrival").dominantShare).toBeGreaterThan(0.95);
  // Strike: dull and low, with enough between 200 and 400 Hz for a speaker that has no bass.
  expect(report("strike").bands.below200).toBeGreaterThan(0.8);
  expect(report("strike").bands.from200to1k).toBeGreaterThan(0.05);
  expect(above1k(report("strike"))).toBeLessThan(0.001);
  // Handover: a low thud under a breath, and the breath is what a small speaker carries.
  expect(report("handover").bands.below200).toBeGreaterThan(0.5);
  expect(report("handover").bands.from200to1k).toBeGreaterThan(0.1);
  // Launch light: cold, nothing low.
  expect(report("launch_light").bands.below200).toBeLessThan(0.01);
  expect(report("launch_light").centroidHz).toBeGreaterThan(700);
  // Contact: the warm one, the lowest centre of the pitched cues and almost nothing above 1 kHz.
  expect(above1k(report("contact"))).toBeLessThan(0.02);
  for (const other of ["arrival", "launch_light", "transmit"] as const) {
    expect(report("contact").centroidHz, other).toBeLessThan(report(other).centroidHz);
  }
  // Transmit: a tail that reaches up into noise.
  expect(above1k(report("transmit"))).toBeGreaterThan(0.1);
});

test("everything one handover can deliver is spread out, merged and under the ceiling", () => {
  const r = report("handover_burst");
  expect(r.plan?.map((cue) => cue.name)).toEqual(["handover", "contact", "launch_light", "strike"]);
  const starts = r.plan?.map((cue) => cue.at) ?? [];
  for (let i = 1; i < starts.length; i += 1) expect((starts[i] ?? 0) - (starts[i - 1] ?? 0)).toBeGreaterThanOrEqual(0.5);
  expect(r.peak).toBeLessThan(MINUS_1_DBFS);
});

test("a pile of eleven voices on one sample still cannot pass the ceiling", () => {
  const r = report("pile_up");
  expect(r.peak).toBeGreaterThan(KNEE);
  expect(r.peak).toBeLessThanOrEqual(CEILING + 1e-6);
  expect(r.peak).toBeLessThan(MINUS_1_DBFS);
});

test("a strike cuts what was sounding without a click and leaves one second of silence", () => {
  const { before, cut, silence, after } = report("strike_in_room").windows;
  expect(silence?.to ?? 0).toBeCloseTo((silence?.from ?? 0) + 1, 9);
  expect(silence?.peak, "exactly silent: room tone and earlier cues both").toBe(0);
  expect(cut?.maxStep ?? 1, "no step larger than the sound before it already had").toBeLessThanOrEqual((before?.maxStep ?? 0) * 1.25);
  expect(after?.rmsDb, "the room comes back").toBeGreaterThanOrEqual(ROOM_RMS_DB[0]);
  expect(after?.rmsDb).toBeLessThanOrEqual(ROOM_RMS_DB[1]);
});

test("moving the volume in mid-chord makes no click", () => {
  const { before, down, up } = report("volume_step").windows;
  expect(down?.maxStep ?? 1).toBeLessThanOrEqual((before?.maxStep ?? 0) * 1.1);
  expect(up?.maxStep ?? 1).toBeLessThanOrEqual((before?.maxStep ?? 0) * 1.1);
  expect(down?.rms ?? 1).toBeLessThan(before?.rms ?? 0);
});

test("closing and opening the gate in mid-chord makes no click, and closed is exactly silent", () => {
  const { before, closing, closed, opening } = report("gate").windows;
  expect(closing?.maxStep ?? 1).toBeLessThanOrEqual((before?.maxStep ?? 0) * 1.1);
  expect(closed?.peak).toBe(0);
  expect(opening?.maxStep ?? 1).toBeLessThanOrEqual((before?.maxStep ?? 0) * 1.1);
  expect(opening?.rms).toBeGreaterThan(0);
});

test("the measurements, and the WAVs when a directory is given", async () => {
  const table = [...reports.values()].map((r) => ({
    name: r.name,
    peakDb: Number(r.peakDb.toFixed(2)),
    rmsDb: Number(r.rmsDb.toFixed(2)),
    audibleSeconds: Number(r.duration.toFixed(3)),
    renderedSeconds: Number(r.seconds.toFixed(3)),
    attackMs: Number(r.attackMs.toFixed(1)),
    tailMs: Number(r.tailMs.toFixed(0)),
    maxStep: Number(r.maxStep.toFixed(4)),
    openStep: Number(r.openStep.toFixed(5)),
    closeStep: Number(r.closeStep.toFixed(5)),
    centroidHz: Math.round(r.centroidHz),
    dominantHz: Math.round(r.dominantHz),
    bandsPercent: [r.bands.below200, r.bands.from200to1k, r.bands.from1kto4k, r.bands.above4k].map((share) => Number((share * 100).toFixed(1))),
    windows: r.windows,
    plan: r.plan,
  }));
  await test.info().attach("measurements.json", { body: JSON.stringify(table, null, 2), contentType: "application/json" });
  for (const row of table) {
    console.log(
      `${row.name.padEnd(15)} peak ${row.peakDb} dBFS  rms ${row.rmsDb} dBFS  audible ${row.audibleSeconds} s  ` +
        `attack ${row.attackMs} ms  tail ${row.tailMs} ms  max step ${row.maxStep}  centroid ${row.centroidHz} Hz  ` +
        `bands ${row.bandsPercent.join("/")} %`,
    );
  }
  if (!OUT) return;

  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "measurements.json"), JSON.stringify(table, null, 2));
  for (const name of reports.keys()) {
    const pcm = await page.evaluate(async (what) => {
      const rendered = await (window.__los?.provider("audio") as unknown as AudioProbe).render(what, { samples: true });
      const samples = rendered.samples ?? new Float32Array(0);
      const ints = new Int16Array(samples.length);
      for (let i = 0; i < ints.length; i += 1) ints[i] = Math.round(Math.max(-1, Math.min(1, samples[i] ?? 0)) * 32767);
      const bytes = new Uint8Array(ints.buffer);
      let text = "";
      for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return { base64: btoa(text), sampleRate: rendered.sampleRate };
    }, name);
    const data = Buffer.from(pcm.base64, "base64");
    const header = Buffer.alloc(44);
    header.write("RIFF", 0);
    header.writeUInt32LE(36 + data.length, 4);
    header.write("WAVEfmt ", 8);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20); // PCM
    header.writeUInt16LE(1, 22); // mono
    header.writeUInt32LE(pcm.sampleRate, 24);
    header.writeUInt32LE(pcm.sampleRate * 2, 28);
    header.writeUInt16LE(2, 32);
    header.writeUInt16LE(16, 34);
    header.write("data", 36);
    header.writeUInt32LE(data.length, 40);
    writeFileSync(join(OUT, `${name}.wav`), Buffer.concat([header, data]));
  }
});
