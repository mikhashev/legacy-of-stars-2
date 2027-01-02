/**
 * The register of discoveries: the results of science the game stands on (`data/discoveries.json`,
 * explained in `src/discoveries.py`). Nothing here names one: a new one is an entry and its texts.
 * A game keeps the entries that were in force when it began.
 */
import type { Question } from "./crisisTexts";
import { atMost100, emit, yearNow, type Game } from "./game";
import { noteNews } from "./interest";
import { text } from "./textkeys";
import { centiLightYears, probeReportGenerations, yearOfGeneration } from "./time";

export interface DiscoveryEntry {
  /** Of publication. */
  readonly year: number;
  /** `measured`, `proved`, `claimed`, `disputed` or `refuted`; the last acts in no new game. */
  readonly status: string;
  readonly question?: Question & { readonly needs_technology?: string; readonly report?: string };
}
export type Register = Readonly<Record<string, DiscoveryEntry>>;

/** One sent to what a discovery describes. */
export interface Probe {
  readonly discovery: string;
  readonly distance_ly: number;
  readonly report_gen: number;
}

export const inForce = (register: Register): string[] => Object.keys(register).filter((name) => register[name]!.status !== "refuted");

/** Whether the programme may be asked about it by now. */
export function mayBeAsked(game: Game, name: string): boolean {
  const entry = game.data.discoveries[name]!;
  const needed = entry.question?.needs_technology;
  return game.discoveries.includes(name) && yearNow(game) >= entry.year && (needed === undefined || (game.technologies.get(needed)?.researched ?? false));
}

export function sendProbe(game: Game, discovery: string, distance: number): void {
  const report_gen = game.state.generation + probeReportGenerations(centiLightYears(distance));
  game.probes.push({ discovery, distance_ly: distance, report_gen });
}

const PROBE_KNOWLEDGE = 25;
const PROBE_SUPPORT = 10;

export function deliverProbeReports(game: Game): void {
  const { state } = game;
  const due = game.probes.filter((probe) => probe.report_gen <= state.generation);
  game.probes = game.probes.filter((probe) => !due.includes(probe));
  for (const { discovery } of due) {
    state.knowledge_base = atMost100(state.knowledge_base + PROBE_KNOWLEDGE);
    state.public_support = atMost100(state.public_support + PROBE_SUPPORT);
    noteNews(game);
    emit(game, "bonus", text(`discovery.${discovery}.report`, game.data.discoveries[discovery]!.question!.report!));
  }
}

/** What is published by this year. */
export function discoveriesView(game: Game): Record<string, unknown>[] {
  const year = yearNow(game);
  const reports = new Map(game.probes.map((probe) => [probe.discovery, yearOfGeneration(probe.report_gen)]));
  return Object.entries(game.data.discoveries)
    .filter(([, entry]) => entry.year <= year)
    .map(([id, entry]) => ({ id, year: entry.year, status: entry.status, in_force: game.discoveries.includes(id), probe_report_year: reports.get(id) ?? null }));
}
