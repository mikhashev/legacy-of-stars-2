/**
 * What the research sheet knows of a technology beside the engine's list of available ones:
 * what it needs, what it opens, and where its science was read. The tree is the engine's own
 * file, `data/tech_tree.json`; nothing here decides whether something may be researched.
 */
import tree from "../../../data/tech_tree.json";
import sources from "../../../data/tech_sources.json";
import discoveries from "../../../data/discoveries.json";
import type { Technology, ViewState } from "../types";

interface TreeEntry {
  id: string;
  name: string;
  tier: number;
  cost: number;
  min_generation: number;
  prerequisites: string[];
}

const TREE: readonly TreeEntry[] = tree.technologies as TreeEntry[];

/** How far the thing itself has come in the real world. */
export type TechStatus = "real" | "past" | "building" | "lab" | "study" | "speculative";

export interface TechScience {
  status: TechStatus;
  sources: { cite: string; url: string }[];
}

export function scienceOf(id: string): TechScience | null {
  return (sources as Record<string, TechScience>)[id] ?? null;
}

/** Where an entry of the register of discoveries was published. */
export function discoverySources(id: string): TechScience["sources"] {
  return (discoveries as Record<string, Pick<TechScience, "sources">>)[id]?.sources ?? [];
}

/** The technologies `id` is a step towards. */
export function opens(id: string): string[] {
  return TREE.filter((entry) => entry.prerequisites.includes(id)).map((entry) => entry.id);
}

/** The points a technology takes now; a state from before `cost_now` has only the listed cost. */
export function priceOf(tech: Technology): number {
  return tech.cost_now ?? tech.cost;
}

export interface Waiting {
  tech: Technology;
  missing: number;
  /** Generations until the income covers it if nothing else is bought; `null` without income. */
  generations: number | null;
}

export interface Closed {
  id: string;
  cost: number;
  /** Technologies that must come first and have not. */
  needs: string[];
  /** The generation it opens in, when that is still ahead. */
  fromGeneration: number | null;
  /** The engine's own reason, for a technology it lists and refuses. */
  tech: Technology | null;
}

export interface ResearchBoard {
  ready: Technology[];
  waiting: Waiting[];
  closed: Closed[];
  /** Technologies further down the tree, not listed by name. */
  beyond: number;
}

/** Sorts every technology not yet researched by what stands in its way. */
export function researchBoard(view: ViewState): ResearchBoard {
  const points = view.status.research_points;
  const income = view.status.passive_rp;
  const researched = new Set(view.technologies.researched);
  const available = new Map(view.technologies.available.map((tech) => [tech.id, tech]));
  const byPrice = (a: Technology, b: Technology): number => priceOf(a) - priceOf(b);
  const open = [...available.values()].filter((tech) => !tech.locked).sort(byPrice);

  const closed: Closed[] = [];
  let beyond = 0;
  for (const entry of TREE) {
    if (researched.has(entry.id)) continue;
    const tech = available.get(entry.id) ?? null;
    if (tech && !tech.locked) continue;
    const needs = entry.prerequisites.filter((id) => !researched.has(id));
    // One step ahead: everything it still needs can itself be worked on now.
    if (!needs.every((id) => available.has(id))) {
      beyond += 1;
      continue;
    }
    closed.push({
      id: entry.id,
      cost: entry.cost,
      needs,
      fromGeneration: entry.min_generation > view.generation ? entry.min_generation : null,
      tech,
    });
  }
  closed.sort((a, b) => (a.fromGeneration ?? 0) - (b.fromGeneration ?? 0) || a.cost - b.cost);

  return {
    ready: open.filter((tech) => priceOf(tech) <= points),
    waiting: open
      .filter((tech) => priceOf(tech) > points)
      .map((tech) => {
        const missing = Math.ceil(priceOf(tech) - points);
        return { tech, missing, generations: income > 0 ? Math.ceil(missing / income) : null };
      }),
    closed,
    beyond,
  };
}
