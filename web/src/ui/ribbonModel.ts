/**
 * The Light Ribbon as data (DEMO_PLAN section 2 and 4.4, GDD 5.13): everything in flight and
 * every date on which something could arrive, on an axis of years.
 *
 * Built from `ViewState` and nothing else, so it is the same whether or not a reply is
 * coming: a reply window and an all-clear depend only on the year a message was sent and on
 * the distance. No rule lives here. Every year is one the engine published, or the midpoint
 * of two it published (a signal lands halfway between its sending and the earliest reply).
 */
import type { SentMessage, StarSystem, ViewState } from "../types";

/** The `data-kind` values of a `ribbon-item` (DEMO_PLAN 5.4). */
export type RibbonKind = "message" | "reply-window" | "launch-light" | "fleet" | "all-clear" | "ark" | "wow";

export interface RibbonItem {
  kind: RibbonKind;
  /** A name from `systems[]`. */
  system: string;
  year: number;
  /** The year the message this date belongs to was sent; for a launch, the year it left. */
  sentYear?: number;
  /** A fleet due after the last tick: drawn at the end of the axis, with its true year. */
  beyond?: boolean;
}

/** A reply window that is open now: a bar along the axis until the message's all-clear. */
export interface RibbonWindow {
  system: string;
  /** The year an answer first became possible. */
  openYear: number;
  /** Where the bar ends: the all-clear year, or the end of the ribbon when there is none. */
  untilYear: number;
}

export interface RibbonModel {
  /** The current year: the left end of the axis. */
  from: number;
  /** The right end: eight handovers ahead. */
  to: number;
  /** One tick per handover, `from` first. */
  ticks: number[];
  /** Dated things on the axis, oldest first. */
  items: RibbonItem[];
  windows: RibbonWindow[];
  /** What lies past the right end, oldest first: not drawn on the axis, counted beside it. */
  beyond: RibbonItem[];
}

export const YEARS_PER_GENERATION = 25;
/** The axis runs this many handovers ahead (GDD 8.1). */
export const RIBBON_GENERATIONS = 8;

/**
 * Which caption wins when two would overlap: what can hurt first, then what we wait for.
 * The light of a launch sits at "now" and its fleet has a mark of its own, so it yields.
 */
export const KIND_PRIORITY: Record<RibbonKind, number> = {
  fleet: 6,
  "reply-window": 5,
  message: 4,
  "launch-light": 3,
  "all-clear": 2,
  ark: 1,
  wow: 0,
};

/** The first year of a generation: a unit conversion, the same one the engine uses. */
export function yearOfGeneration(view: Pick<ViewState, "start_year">, generation: number): number {
  return view.start_year + (generation - 1) * YEARS_PER_GENERATION;
}

/**
 * The year our signal lands. The engine publishes the year an answer could first be back
 * (send year plus twice the light-time), so the landing is the midpoint; without that field
 * it is the first year of the generation the engine says the message arrives in.
 */
export function arrivalYear(view: Pick<ViewState, "start_year">, message: SentMessage): number {
  const sent = yearOfGeneration(view, message.generation);
  if (message.expected_reply_year === undefined) return yearOfGeneration(view, message.arrival_gen);
  return Math.ceil((sent + message.expected_reply_year) / 2);
}

/** True while an answer to this message is still possible as far as the player can know. */
export function awaitsReply(message: SentMessage): boolean {
  return message.fate === undefined || message.fate === "in_flight" || message.fate === "unanswered";
}

/**
 * True when a fleet from this star is already listed. Its own arrival date then says more
 * than any all-clear, and can lie after it (a warning network delays a landing), so the
 * all-clear of a letter to that star is not shown beside it.
 */
export function fleetListed(view: Pick<ViewState, "threats">, system: string): boolean {
  return view.threats.some((threat) => threat.source === system);
}

function messageDates(view: ViewState, system: StarSystem, items: RibbonItem[], windows: RibbonWindow[], to: number): void {
  const allClearShown = !fleetListed(view, system.name);
  for (const message of system.messages_sent) {
    // Known at once that nobody is there: nothing of this message is still awaited.
    if (message.fate === "nobody") continue;
    const sentYear = yearOfGeneration(view, message.generation);
    const lands = arrivalYear(view, message);
    if (lands > view.year) items.push({ kind: "message", system: system.name, year: lands, sentYear });
    const opens = message.expected_reply_year;
    if (awaitsReply(message) && opens !== undefined) {
      if (opens > view.year) items.push({ kind: "reply-window", system: system.name, year: opens, sentYear });
      else {
        const until = (allClearShown ? message.all_clear_year : undefined) ?? to;
        if (until > view.year) windows.push({ system: system.name, openYear: opens, untilYear: Math.min(until, to) });
      }
    }
    if (allClearShown && message.all_clear_year !== undefined && message.all_clear_year > view.year) {
      items.push({ kind: "all-clear", system: system.name, year: message.all_clear_year, sentYear });
    }
  }
}

export function ribbonModel(view: ViewState): RibbonModel {
  const from = view.year;
  const to = from + RIBBON_GENERATIONS * YEARS_PER_GENERATION;
  const ticks = Array.from({ length: RIBBON_GENERATIONS + 1 }, (_, index) => from + index * YEARS_PER_GENERATION);
  const dated: RibbonItem[] = [];
  const windows: RibbonWindow[] = [];

  for (const system of view.systems) messageDates(view, system, dated, windows, to);

  for (const threat of view.threats) {
    // The light of a launch that arrived within this director's term sits at "now".
    if (threat.launch_seen_year !== undefined && threat.launch_seen_year > view.year - YEARS_PER_GENERATION) {
      dated.push({
        kind: "launch-light",
        system: threat.source,
        year: Math.max(threat.launch_seen_year, from),
        ...(threat.launch_year !== undefined ? { sentYear: threat.launch_year } : {}),
      });
    }
    dated.push({ kind: "fleet", system: threat.source, year: Math.max(threat.arrival_year, from) });
  }

  for (const world of view.genesis.worlds) {
    if (world.resolved || world.is_destroyed || world.arrival_gen <= view.generation) continue;
    dated.push({ kind: "ark", system: world.system_name, year: yearOfGeneration(view, world.arrival_gen) });
  }

  // Our 1977 reply is on its way for millennia, and the answer to it for as long again.
  const { source, arrival_year: lands, expected_reply_year: opens } = view.wow;
  if (source && lands && opens) {
    if (lands > view.year) dated.push({ kind: "wow", system: source, year: lands });
    else if (opens > view.year) dated.push({ kind: "reply-window", system: source, year: opens, sentYear: view.start_year });
  }

  dated.sort((a, b) => a.year - b.year || KIND_PRIORITY[b.kind] - KIND_PRIORITY[a.kind]);
  return {
    from,
    to,
    ticks,
    // A fleet is never left off the axis: one due past the edge is held at the edge.
    items: dated.filter((item) => item.year <= to || item.kind === "fleet").map((item) => (item.year > to ? { ...item, beyond: true } : item)),
    windows,
    beyond: dated.filter((item) => item.year > to && item.kind !== "fleet"),
  };
}

/** Where a year sits along the axis, 0 at "now" and 1 at the right end. */
export function ribbonPosition(model: Pick<RibbonModel, "from" | "to">, year: number): number {
  return Math.min(1, Math.max(0, (year - model.from) / (model.to - model.from)));
}

interface Measured {
  /** Left edge of the caption, in pixels along the ribbon. */
  left: number;
  width: number;
  priority: number;
}

/**
 * Which captions are drawn in full. Two captions never overlap: the lower priority one
 * keeps its mark on the axis and shows its caption on hover or focus. `gap` is the clear
 * space kept between two captions.
 */
export function visibleCaptions(measured: readonly Measured[], gap: number): boolean[] {
  const order = measured.map((_, index) => index).sort((a, b) => (measured[b]?.priority ?? 0) - (measured[a]?.priority ?? 0));
  const shown: boolean[] = measured.map(() => false);
  const taken: Measured[] = [];
  for (const index of order) {
    const box = measured[index];
    if (!box) continue;
    const clash = taken.some((other) => box.left < other.left + other.width + gap && other.left < box.left + box.width + gap);
    if (clash) continue;
    shown[index] = true;
    taken.push(box);
  }
  return shown;
}
