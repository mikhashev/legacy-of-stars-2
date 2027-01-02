/** What can be done about a fleet that has been seen: shelter, evacuation, and an offer of peace. */
import { effectiveSkill } from "./director";
import { ONE_AP, director, noActionPoints, noteAction, yearNow, type Game } from "./game";
import { stateIn } from "./observed";
import { int, round } from "./python";
import { text, type Words } from "./textkeys";
import { defend, defensePercent, generationsLeft, isDefended, type Defense, type Threat } from "./threats";
import { centiLightYears, roundTripGenerations, yearOfGeneration } from "./time";

const DONE: Record<Defense, Words> = {
  emergency: text("message.defend.emergency_done", "Emergency Defense Protocol already activated for this threat!"),
  evacuate: text("message.defend.evacuation_done", "Evacuation already completed for this threat!"),
  diplomacy: text("message.defend.diplomacy_done", "Diplomatic contact already attempted for this threat!"),
};

/**
 * When an offer sent now shows its effect: light there, and back. The order overtakes the fleet on
 * its way, and the light of the turn has the rest to go (`turn_seen_with_the_answer` in Lean).
 */
const peaceAnswerGeneration = (game: Game, threat: Threat): number => game.state.generation + roundTripGenerations(centiLightYears(threat.source.distance));

function refusal(game: Game, threat: Threat, by: Defense): Words | null {
  const { state } = game;
  if (isDefended(threat, by)) return DONE[by];
  if (generationsLeft(threat, state.generation) <= 0) return text("message.defend.too_late", "Too late! The attack has already arrived.");
  const answer = peaceAnswerGeneration(game, threat);
  const { arrival_gen: arrival } = threat;
  if (by === "diplomacy" && answer > arrival) {
    const system = threat.source.name;
    const year = yearOfGeneration(answer);
    const words = `Too late for an offer of peace: an answer from ${system} could be seen no earlier than Generation ${answer} (Year ${year}), and the fleet lands in Generation ${arrival}.`;
    return text("message.defend.diplomacy_too_late", words, { system, generation: answer, year, arrival });
  }
  if (by !== "emergency") return state.action_points < 1 ? noActionPoints() : null;
  const n = state.max_action_points;
  return state.action_points < n ? text("message.defend.emergency_needs_all", `Emergency Defense Protocol requires ALL action points (${n} AP)!`, { n }) : null;
}

/** Defends against a fleet, or says why not. */
export function defendAgainst(game: Game, threat: Threat, by: Defense): void {
  const refused = refusal(game, threat, by);
  if (refused) {
    game.message = refused;
    return;
  }
  const { state } = game;
  const system = threat.source.name;
  const eta = generationsLeft(threat, state.generation);
  const coming = `Fleet from ${system} ETA: ${eta} generations\n`;

  if (by === "emergency") {
    state.action_points = 0;
    noteAction(game, "defend", text("log.defend.emergency", `Emergency defense against ${system}`, { system }), text("cost.all_ap", "all AP"));
    defend(threat, by);
    const defense = defensePercent(threat);
    const words = `🛡️ EMERGENCY DEFENSE PROTOCOL ACTIVATED 🛡️

All available resources diverted to planetary defense.
Expected damage reduction: 50%
Current total defense: ${defense}%

${coming}`;
    game.message = text("message.defend.emergency", words, { system, reduction: 50, defense, eta });
    return;
  }

  state.action_points -= 1;
  if (by === "evacuate") {
    noteAction(game, "defend", text("log.defend.evacuate", `Evacuated infrastructure against ${system}`, { system }), ONE_AP);
    defend(threat, by);
    const defense = defensePercent(threat);
    const words = `🚀 EVACUATION PROTOCOL INITIATED 🚀

Critical infrastructure and population being relocated.
Expected casualty reduction: 30%
Current total defense: ${defense}%

${coming}`;
    game.message = text("message.defend.evacuate", words, { system, reduction: 30, defense, eta });
    return;
  }

  noteAction(game, "defend", text("log.defend.diplomacy", `Diplomatic contact with ${system}`, { system }), ONE_AP);
  defend(threat, by);
  offerPeace(game, threat);
  const { answer_gen: generation } = threat.peace_offer!;
  const year = yearOfGeneration(generation);
  const defense = defensePercent(threat);
  const words = `📡 PEACE OFFER SENT 📡

The offer is on its way to ${system} at the speed of light.
If they call their fleet back, we will see it turn in Generation ${generation} (Year ${year}), not before.
Until then the fleet has to be counted as coming.

${coming}Defense preparations: ${defense}% damage reduction
`;
  game.message = text("message.defend.diplomacy", words, { system, generation, year, eta, defense });
}

/** Whoever reads the offer decides, as they are then. Only a trapper who hides little ever agrees. */
function offerPeace(game: Game, threat: Threat): void {
  const { source } = threat;
  const skill = effectiveSkill(director(game), "diplomacy");
  const reader = stateIn(source, yearNow(game) + round(source.distance));
  const willing = reader.strategy === "LBA" && reader.deception < 0.4;
  const chance = 0.3 + skill * 0.2;
  threat.peace_offer = {
    answer_gen: peaceAnswerGeneration(game, threat),
    // Drawn whoever they are: what comes next must not tell them apart.
    accepted: willing ? game.stream.chance(chance) : game.stream.held() > 0,
    director: director(game).name,
    skill: int(skill * 100),
  };
}
