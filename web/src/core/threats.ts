/**
 * Fleets on their way to Earth: `src/attack_warning.py`, and what of `src/legacy_of_stars_v3.py`
 * says where a fleet is and what it does when it lands. A fleet is listed only once the light of
 * its launch is here; before that nobody on Earth knows of it.
 */
import { int, round } from "./python";
import { SaveError, Saved } from "./saved";
import type { Star } from "./star";
import { identifier } from "./textkeys";
import { FLEET_SPEED, FUSION_SPEED, SAIL_SPEED, centiLightYears, launchSeenYears, yearOfGeneration } from "./time";
import { STAGES, type Stage } from "./timeline";

/** What is sent, its name in English and its speed in thousandths of the speed of light. */
const KINDS = new Map([
  ["fleet", { label: "hostile fleet", speed: FLEET_SPEED }],
  ["laser_sail_probe", { label: "laser-sail probe swarm (0.175c)", speed: SAIL_SPEED }],
  ["fusion_strike", { label: "fusion strike fleet (0.12c)", speed: FUSION_SPEED }],
  ["wow_fleet", { label: "fleet from the WOW! signal source", speed: FLEET_SPEED }],
  ["genesis_fleet", { label: "fleet from a civilization we seeded", speed: FLEET_SPEED }],
  ["mirror_fleet", { label: "fleet from the mirror civilization", speed: FLEET_SPEED }],
]);

export interface Threat {
  readonly source: Star;
  arrival_gen: number;
  readonly detected_gen: number;
  readonly attack_type: string;
  /** How far along they were when it left: a fleet is as strong as those who built it. Null in old saves. */
  readonly source_stage_name: Stage | null;
  /** When it left. Null in old saves. */
  readonly launch_year: number | null;
  /** By their English names, which is how a save holds them. */
  defensive_actions_taken: string[];
  /** The share of the damage that is left. */
  defense_multiplier: number;
  /** An offer of peace on its way. */
  peace_offer: PeaceOffer | null;
}

/** They answer as light travels: whether they agree is hidden until the turn of the fleet could be seen. */
export interface PeaceOffer {
  readonly answer_gen: number;
  readonly accepted: boolean;
  /** Who offered it, and how good at it they were, in per cent. */
  readonly director: string;
  readonly skill: number;
}

const DEFENSES = {
  emergency: { name: "Emergency Defense Protocol", leaves: 0.5 },
  evacuate: { name: "Evacuation", leaves: 0.7 },
  /** May turn them back, and softens nothing. */
  diplomacy: { name: "Diplomatic Contact", leaves: 1 },
} as const;
export type Defense = keyof typeof DEFENSES;

export const typeLabel = (type: string): string => KINDS.get(type)?.label ?? type.replaceAll("_", " ");
const speedOf = (threat: Threat): number => KINDS.get(threat.attack_type)?.speed ?? FLEET_SPEED;
export const generationsLeft = (threat: Threat, generation: number): number => Math.max(0, threat.arrival_gen - generation);
/** How much of the damage is averted, in per cent. */
export const defensePercent = (threat: Threat): number => int((1 - threat.defense_multiplier) * 100);

export const isDefended = (threat: Threat, by: Defense): boolean => threat.defensive_actions_taken.includes(DEFENSES[by].name);
export function defend(threat: Threat, by: Defense): void {
  threat.defense_multiplier *= DEFENSES[by].leaves;
  threat.defensive_actions_taken.push(DEFENSES[by].name);
}
/** The ids of the defences made; one this version does not know is called by its name. */
export const defenseIds = (threat: Threat): string[] =>
  threat.defensive_actions_taken.map((name) => (Object.keys(DEFENSES) as Defense[]).find((id) => DEFENSES[id].name === name) ?? identifier(name));

/**
 * When it left its star. Where an old save does not say: early enough to be here when it is due,
 * and for its launch light to have been here when it was listed.
 */
export function launchYear(threat: Threat): number {
  if (threat.launch_year !== null) return threat.launch_year;
  const travel = Math.ceil((centiLightYears(threat.source.distance) * 10) / speedOf(threat));
  return Math.min(yearOfGeneration(threat.arrival_gen) - travel, yearOfGeneration(threat.detected_gen) - seenAfter(threat));
}
const seenAfter = (threat: Threat): number => launchSeenYears(centiLightYears(threat.source.distance));

/** Where it must be by now, in light-years from Earth: arithmetic, not a sighting. */
export function inferredDistance(threat: Threat, year: number): number {
  const thousandths = centiLightYears(threat.source.distance) * 10 - speedOf(threat) * (year - launchYear(threat));
  return Math.floor((Math.max(0, thousandths) + 50) / 100) / 10;
}

const builders = (threat: Threat): Stage | null => threat.source_stage_name ?? threat.source.civilization_stage;

/** One entry of `threats` in the view. */
export function threatView(threat: Threat, index: number, generation: number): Record<string, unknown> {
  const launched = launchYear(threat);
  return {
    index,
    source: threat.source.name,
    attack_type: threat.attack_type,
    type_label: typeLabel(threat.attack_type),
    eta: generationsLeft(threat, generation),
    arrival_gen: threat.arrival_gen,
    arrival_year: yearOfGeneration(threat.arrival_gen),
    source_distance: round(threat.source.distance, 1),
    enemy_stage: builders(threat) ?? "UNKNOWN",
    defense_pct: defensePercent(threat),
    actions_taken: [...threat.defensive_actions_taken],
    actions_taken_ids: defenseIds(threat),
    launch_year: launched,
    launch_seen_year: launched + seenAfter(threat),
    inferred_distance_ly: inferredDistance(threat, yearOfGeneration(generation)),
    peace_answer_gen: threat.peace_offer?.answer_gen ?? null,
    peace_answer_year: threat.peace_offer ? yearOfGeneration(threat.peace_offer.answer_gen) : null,
  };
}

/** What Earth has against any fleet. Every number is the share of the damage it leaves. */
export interface Shields {
  tech_level: number;
  passive_defense_bonus: number;
  /** Against probes only. */
  von_neumann_defense_bonus: number;
  /** The share of the damage the Wow! source's advice averts. */
  wow_damage_reduction: number;
  has_backup_colonies: boolean;
  ultimate_survival: boolean;
}

export interface Blow {
  /** How far along its builders were, where that is known. */
  stage: Stage | "UNKNOWN";
  severity: "DEVASTATING" | "ADVANCED" | "SIGNIFICANT";
  /** Nothing is left of us. */
  fatal: boolean;
  support_loss: number;
  funding_loss: number;
  /** The share of the damage averted, in per cent. */
  reduction: number;
  /** What made a fatal blow survivable. */
  saved_by: "none" | "defenses" | "colonies" | "evacuation";
}

/** What the fleet does when it lands. */
export function blow(threat: Threat, earth: Shields): Blow {
  const stage = builders(threat);
  const gap = STAGES.indexOf(stage ?? "DIGITAL") - earth.tech_level;
  const [support, funding, severity] = gap >= 2 ? ([50, 40, "DEVASTATING"] as const) : gap >= 1 ? ([40, 30, "ADVANCED"] as const) : ([25, 15, "SIGNIFICANT"] as const);

  let left = threat.defense_multiplier * earth.passive_defense_bonus;
  left *= 1 - earth.wow_damage_reduction;
  if (threat.attack_type === "laser_sail_probe") left *= earth.von_neumann_defense_bonus;
  const found: Blow = {
    stage: stage ?? "UNKNOWN",
    severity,
    fatal: false,
    support_loss: int(support * left),
    funding_loss: int(funding * left),
    reduction: int((1 - left) * 100),
    saved_by: "none",
  };
  if (severity !== "DEVASTATING") return found;
  if (left <= 0.5) return { ...found, saved_by: "defenses" };
  if (earth.has_backup_colonies) return { ...found, saved_by: "colonies" };
  if (earth.ultimate_survival)
    return { ...found, saved_by: "evacuation", support_loss: Math.min(found.support_loss, 30), funding_loss: Math.min(found.funding_loss, 20) };
  return { ...found, fatal: true };
}

export const writeThreat = (threat: Threat): Record<string, unknown> => ({
  ...threat,
  source: threat.source.name,
  defensive_actions_taken: [...threat.defensive_actions_taken],
  peace_offer: threat.peace_offer && { ...threat.peace_offer },
});

/** Null for a fleet of a star the save does not have. */
export function readThreat(item: unknown, stars: ReadonlyMap<string, Star>, where = "threat"): Threat | null {
  const saved = new Saved(item, where);
  const name = saved.raw("source");
  if (typeof name === "object" && name !== null) throw saved.damaged("source");
  const source = typeof name === "string" ? stars.get(name) : undefined;
  if (!source) return null;
  const arrival = saved.number("arrival_gen");
  return {
    source,
    arrival_gen: arrival,
    detected_gen: saved.number("detected_gen", arrival),
    attack_type: saved.text("attack_type", "fleet"),
    source_stage_name: saved.orNull("source_stage_name", (field) => saved.oneOf(field, STAGES)),
    launch_year: saved.orNull("launch_year", saved.whole),
    defensive_actions_taken: saved.list("defensive_actions_taken", (action, at) => {
      if (typeof action !== "string") throw new SaveError(at, action);
      return action;
    }),
    defense_multiplier: saved.number("defense_multiplier", 1),
    peace_offer: saved.orNull("peace_offer", (field) => {
      const offer = saved.nested(field);
      return { answer_gen: offer.whole("answer_gen"), accepted: offer.flag("accepted"), director: offer.text("director"), skill: offer.whole("skill") };
    }),
  };
}
