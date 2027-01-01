/** What the Python engine said of overheard radio and of fleets (`scripts/threats_table.py`), and the same asked of the TypeScript core. */
import { listenToEarth, noticeChance } from "../../../src/core/leakage";
import { PyRandom } from "../../../src/core/random";
import { readStar } from "../../../src/core/starSave";
import { blow, defend, readThreat, threatView, writeThreat, type Blow, type Defense, type Shields } from "../../../src/core/threats";

interface Heard {
  star: unknown;
  leaking: number;
  seed: number;
  found: [answer: string, light: number, arrival: number, stage: string | null] | null;
  generation: number;
  marked: boolean;
  next: number;
}
interface Landed {
  star: { name: string };
  threat: Record<string, unknown>;
  defenses: Defense[];
  views: [generation: number, view: unknown][];
  earth: Shields;
  /** Python names the severity and the saviour of a blow we outlived, and the builders' stage of one we did not. */
  blow: Partial<Blow>;
}
export interface ThreatsTable {
  chances: [distance: number, year: number, leaking: number, chance: number][];
  overheard: Heard[];
  landed: Landed[];
}

function listenAgain({ star: saved, leaking, seed, generation: last }: Heard): Heard {
  const star = readStar(saved);
  const stream = new PyRandom(seed);
  let found: Heard["found"] = null;
  let generation = 0;
  while (!found && generation < 11) {
    generation += 1;
    const heard = listenToEarth(star, generation, leaking, stream);
    // Words are a weapon that is as strong as the day they come, whoever sent them.
    if (heard) found = [heard.answer, heard.light_gen, heard.arrival_gen, heard.answer === "information" ? null : heard.stage];
  }
  return { star: saved, leaking, seed, found, generation: found ? generation : last, marked: star.has_detected_earth, next: stream.random() };
}

function landAgain({ star: saved, threat, defenses, views, earth, blow: want }: Landed): Landed {
  const star = readStar(saved);
  const stars = new Map([[star.name, star]]);
  const read = readThreat(threat, stars)!;
  // The defences made again on the fleet as it was first seen; one of another version stays as it is.
  const others = read.defensive_actions_taken.slice(defenses.length);
  const again = { ...read, defensive_actions_taken: [] as string[], defense_multiplier: 1 };
  for (const name of defenses) defend(again, name);
  again.defensive_actions_taken.push(...others);
  const found = blow(again, earth);
  return {
    star: saved,
    threat: writeThreat(again),
    defenses,
    views: views.map(([generation]) => [generation, threatView(again, 1, generation)]),
    earth,
    blow: Object.fromEntries(Object.keys(want).map((key) => [key, found[key as keyof Blow]])),
  };
}

export const threatsInTypeScript = ({ chances, overheard, landed }: ThreatsTable): ThreatsTable => ({
  chances: chances.map(([distance, year, leaking]) => [distance, year, leaking, noticeChance(distance, year, leaking)]),
  overheard: overheard.map(listenAgain),
  landed: landed.map(landAgain),
});
