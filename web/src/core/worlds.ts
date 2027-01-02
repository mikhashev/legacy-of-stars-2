/**
 * The three worlds a game may be played in: how many neighbours there are, and how long they live.
 * `src/worlds.py` explains where the numbers come from.
 */
export const WORLD_NAMES = ["crowded", "ancient", "rare"] as const;
export type WorldName = (typeof WORLD_NAMES)[number];
export const CROWDED: WorldName = "crowded";

export interface World {
  /** Of the chance of the crowded world that somebody arose at a star. */
  readonly share: number;
  /** Mean lifetime in years; null: ages and dangers of the crowded world. */
  readonly lifetime: number | null;
  /** Years between two births among the catalogue's stars; with no lifetime, at most so many. */
  readonly birth_every: number;
  /** Civilizations that have to answer for the contact victory. */
  readonly contacts_goal: number;
}

export const WORLDS: Record<WorldName, World> = {
  crowded: { share: 1, lifetime: null, birth_every: 25, contacts_goal: 5 },
  ancient: { share: 0.85, lifetime: 5_600_000, birth_every: 330_000, contacts_goal: 5 },
  rare: { share: 0.076, lifetime: 500_000, birth_every: 330_000, contacts_goal: 1 },
};
/** The dead whose silence began in these last years are still found. */
const REMEMBERED_YEARS = 5000;

/** With everybody as likely to end in every century, a share this small is dead and still found. */
export const shareOfDead = (lifetime: number): number => REMEMBERED_YEARS / (lifetime + REMEMBERED_YEARS);
