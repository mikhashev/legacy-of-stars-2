/** The technology tree: `data/tech_tree.json`, and what has been made of it in a game. */
import { int } from "./python";
import { Saved, SaveError, isObject } from "./saved";
import { text, type Text } from "./textkeys";
import { yearOfGeneration } from "./time";

export interface DoctrineEntry {
  readonly name: string;
  readonly description?: string;
  readonly effects?: {
    readonly integration?: number;
    readonly public_support?: number;
    readonly funding?: number;
    readonly self_destruct_modifier?: number;
    readonly self_destruct_risk?: number;
  };
}

/** A row of the file. */
export interface TechEntry {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly cost: number;
  readonly prerequisites: readonly string[];
  readonly category: string;
  readonly tier?: number;
  readonly min_generation?: number;
  readonly history?: string;
  /** What it does besides the numbers below: a key of the table in `research.ts`. */
  readonly special?: string;
  /** Research points a generation. */
  readonly passive_rp?: number;
  /** Added to the chance of finding a new star. */
  readonly detection_bonus?: number;
  readonly doctrine_choice?: { readonly name?: string; readonly description?: string; readonly options: readonly DoctrineEntry[] };
}

export interface Tech {
  readonly entry: TechEntry;
  readonly id: string;
  readonly name: string;
  readonly tier: number;
  readonly min_generation: number;
  /** When it can be had, and its history. */
  readonly year_context: Text;
  readonly doctrines: readonly DoctrineEntry[];
  researched: boolean;
  /** Known before 1977. */
  is_legacy: boolean;
  /** By its English name. */
  chosen_doctrine: string | null;
}

function yearContext({ id, history }: TechEntry, generation: number): Text {
  const year = yearOfGeneration(generation);
  const when = generation <= 1 ? text("tech.context.start", "Available from start") : text("tech.context.unlocks", `Unlocks Gen ${generation}+ (Year ${year})`, { generation, year });
  return history ? text("tech.context.with_history", `${when}. ${history}`, { when, history: text(`tech.history.${id}`, history) }) : when;
}

export const techTree = (entries: readonly TechEntry[]): Map<string, Tech> =>
  new Map(
    entries.map((entry) => {
      const { id, name, tier = 0, min_generation = 1 } = entry;
      const doctrines = entry.doctrine_choice?.options ?? [];
      return [id, { entry, id, name, tier, min_generation, year_context: yearContext(entry, min_generation), doctrines, researched: false, is_legacy: false, chosen_doctrine: null }];
    }),
  );

/** `<technology>.<option>` of a doctrine known by its English name; null for one the tree no longer has. */
export function doctrineId(technologies: ReadonlyMap<string, Tech>, name: string): string | null {
  for (const { id, doctrines } of technologies.values()) {
    const at = doctrines.findIndex((option) => option.name === name);
    if (at >= 0) return `${id}.${at}`;
  }
  return null;
}

export const writeTechnologies = (technologies: ReadonlyMap<string, Tech>): Record<string, unknown> =>
  Object.fromEntries(
    [...technologies.values()]
      .filter((tech) => tech.researched || tech.chosen_doctrine)
      .map(({ id, researched, is_legacy, chosen_doctrine }) => [id, { researched, is_legacy, chosen_doctrine }]),
  );

/** One the tree no longer has is passed over. */
export function readTechnologies(technologies: ReadonlyMap<string, Tech>, data: unknown, where = "technologies"): void {
  if (data === undefined) return;
  if (!isObject(data)) throw new SaveError(where, data);
  for (const [id, item] of Object.entries(data)) {
    const tech = technologies.get(id);
    if (!tech) continue;
    const saved = new Saved(item, `${where}.${id}`);
    tech.researched = saved.flag("researched");
    tech.is_legacy = saved.flag("is_legacy");
    tech.chosen_doctrine = saved.orNull("chosen_doctrine", saved.text);
  }
}

/** A share as a line prints it and as the number its reference carries. */
export const wholePercent = (share: number): number => int(share * 100);
