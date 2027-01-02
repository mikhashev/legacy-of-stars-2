/** The person who leads the programme for one generation. */
import type { PyRandom } from "./random";
import { split } from "./python";
import { Saved, SaveError } from "./saved";

export type Skill = "diplomacy" | "science" | "administration";
export const SKILLS: readonly Skill[] = ["diplomacy", "science", "administration"];

export interface Director {
  readonly name: string;
  /** From 0 to 1, before what the traits add. */
  readonly skills: Readonly<Record<Skill, number>>;
  readonly traits: readonly string[];
  readonly generation: number;
}

const FIRST_NAMES = ["Emma", "Liam", "Olivia", "Noah", "Ava", "William", "Sophia", "James", "Isabella", "Logan", "Charlotte", "Benjamin", "Amelia", "Mason", "Harper", "Elijah"];
const LAST_NAMES = ["Smith", "Johnson", "Williams", "Jones", "Brown", "Davis", "Miller", "Wilson", "Taylor", "Clark", "Lewis", "Lee", "Walker", "Hall", "Young", "Harris"];
const TRAITS = ["Cautious", "Bold", "Analytical", "Intuitive", "Diplomatic", "Direct", "Patient", "Efficient", "Visionary", "Traditional"];
/** The trait that helps each skill. */
const HELPS: Record<Skill, string> = { diplomacy: "Diplomatic", science: "Analytical", administration: "Efficient" };

/** Never with a name of the one before: two Smiths in a row read as a dynasty, or as a mistake. */
export function newDirector(stream: PyRandom, generation: number, previous?: Director): Director {
  const names = previous ? split(previous.name) : [];
  const others = (all: readonly string[], taken: string | undefined): readonly string[] => (names.length > 2 ? all.filter((name) => name !== taken) : all);
  const first = stream.choice(others(FIRST_NAMES, names[1]));
  const last = stream.choice(others(LAST_NAMES, names.at(-1)));
  const skills = { diplomacy: stream.uniform(0.5, 1), science: stream.uniform(0.5, 1), administration: stream.uniform(0.5, 1) };
  const traits = stream.sample(TRAITS, stream.randint(1, 3));
  return { name: `Dr. ${first} ${last}`, skills, traits, generation };
}

export function effectiveSkill({ skills, traits }: Director, skill: Skill): number {
  let bonus = traits.includes(HELPS[skill]) ? 0.2 : 0;
  if (traits.includes("Bold")) bonus += 0.1;
  if (traits.includes("Direct") && skill === "diplomacy") bonus -= 0.1;
  return Math.min(1, skills[skill] + bonus);
}

export const writeDirector = (director: Director): Record<string, unknown> => ({ ...director, skills: { ...director.skills }, traits: [...director.traits] });

export function readDirector(item: unknown, where: string): Director {
  const saved = new Saved(item, where);
  const skills = saved.raw("skills") === undefined ? null : saved.nested("skills");
  const skill = (name: Skill): number => skills?.number(name) ?? 0.5;
  return {
    name: saved.text("name"),
    skills: { diplomacy: skill("diplomacy"), science: skill("science"), administration: skill("administration") },
    traits: saved.list("traits", (trait, at) => {
      if (typeof trait !== "string") throw new SaveError(at, trait);
      return trait;
    }),
    generation: saved.number("generation", 0),
  };
}
