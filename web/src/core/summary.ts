/** The report at the end of a game, and the score. It can be asked for at any time; what is still hidden then stays so. */
import { EVIDENCE_GOAL, contacted, totalEvidence, yearNow, type Game } from "./game";
import { genesisSummary } from "./genesis";
import { integrationStatus } from "./integration";
import { observed } from "./observed";
import { int, percent } from "./python";
import type { Tech } from "./techTree";
import { english } from "./textkeys";
import { START_YEAR } from "./time";
import type { Stage } from "./timeline";
import { WOW_RESPONSE_GENERATION } from "./wow";

const STRATEGIES: Record<string, string> = {
  L: "listener - never answered anyone",
  LB: "broadcaster - friendly and open",
  LR: "cautious responder",
  LA: "silent aggressor",
  LBA: "deceptive predator - friendly bait, then a fleet",
};

/** What the programme itself found out. */
const discovered = (game: Game): Tech[] => [...game.technologies.values()].filter((tech) => tech.researched && !tech.is_legacy);

export function scoreParts(game: Game): Record<string, number> {
  const { state } = game;
  return {
    "Generations survived": state.generation * 10,
    "Civilizations contacted": contacted(game).length * 300,
    "Swan songs recovered": game.stats.swan_songs_found * 150,
    "Technologies researched": discovered(game).reduce((total, tech) => total + tech.tier * 50, 0),
    "Fermi evidence": totalEvidence(game) * 40,
    "Integration progress": int(game.integration.level * 500),
    Achievements: game.achievements.length * 100,
    ...(state.victory ? { "Contact victory": 2000 } : {}),
    ...(state.philosophical_victory ? { "Philosophical victory": 3000 } : {}),
    ...(english(state.game_over_reason).toLowerCase().includes("annihilated") ? { "Earth annihilated": -500 } : {}),
  };
}
export const score = (game: Game): number =>
  Math.max(
    0,
    Object.values(scoreParts(game)).reduce((total, part) => total + part, 0),
  );

function outcome({ state }: Game): string {
  if (!state.game_over) return "ONGOING - the program is still active.";
  const reason = english(state.game_over_reason) || "The program ended.";
  if (state.victory && state.philosophical_victory) return `DOUBLE VICTORY - contact network and the Fermi answer. ${reason}`;
  if (state.victory) return `CONTACT VICTORY - humanity is no longer alone. ${reason}`;
  if (state.philosophical_victory) return `PHILOSOPHICAL VICTORY - the Fermi Paradox answered. ${reason}`;
  return `DEFEAT - ${reason}`;
}

const titled = (stage: Stage | null): string => stage?.toLowerCase().replace(/[a-z]+/g, (word) => word[0]!.toUpperCase() + word.slice(1)) ?? "unknown stage";

function contacts(game: Game): string[] {
  const over = game.state.game_over;
  const lines = contacted(game).map((star) => {
    const stage = titled(over ? star.civilization_stage : observed(star, yearNow(game)).stage);
    const intentions = over ? `revealed as ${STRATEGIES[star.true_strategy ?? ""] ?? "unknown"}` : "intentions unknown";
    return `  - ${star.name}: ${star.received_messages.length} reply(ies), ${stage}, ${intentions}`;
  });
  return [`CONTACTS (${lines.length})`, ...(lines.length > 0 ? lines : ["  No civilization ever answered."])];
}

function technology(game: Game): string[] {
  const found = discovered(game);
  const tiers = [...new Set(found.map((tech) => tech.tier))].sort((a, b) => a - b).map((tier) => `T${tier}: ${found.filter((tech) => tech.tier === tier).length}`);
  return [
    `TECHNOLOGY (${found.length} researched)`,
    `  By tier: ${tiers.join(", ") || "none"}`,
    ...(game.active_doctrines.length > 0 ? [`  Doctrines: ${game.active_doctrines.join(", ")}`] : []),
    `  Integration: ${percent(game.integration.level, 0)} - ${integrationStatus(game.integration, game.state.generation)}`,
  ];
}

function wowDecision({ wow, state }: Game): string {
  if (!wow.decided) return "undecided";
  if (!wow.wow_replied) return "stayed silent in 1977 (-15% attack damage)";
  if (wow.outcome) return `replied in 1977 - Generation ${WOW_RESPONSE_GENERATION} outcome: ${wow.outcome}`;
  return `replied in 1977${state.generation < WOW_RESPONSE_GENERATION ? ` - the answer would have arrived in Generation ${WOW_RESPONSE_GENERATION}` : ""}`;
}

const LINE = "=".repeat(64);

export function report(game: Game): string {
  const { state, stats, evidence } = game;
  const songs = [...game.swan_songs.songs.values()].filter((song) => song.discovered);
  const row = (label: string, value: number): string => `  ${label.padEnd(26)}${String(value).padStart(7)}`;
  return [
    LINE,
    "LEGACY OF STARS - FINAL REPORT",
    LINE,
    "",
    "OUTCOME",
    `  ${outcome(game)}`,
    "",
    "TIMELINE",
    `  Generations: ${state.generation} (${START_YEAR} - ${yearNow(game)})`,
    `  Directors who served: ${game.directors.length}`,
    `  Star systems catalogued: ${game.stars.size}`,
    "",
    ...contacts(game),
    "",
    "HOSTILE ENCOUNTERS",
    `  Fleets launched at Earth: ${stats.attacks_scheduled}  |  struck: ${stats.attacks_landed}  |  survived: ${stats.attacks_survived}  |  information attacks: ${stats.info_attacks}`,
    ...(game.threats.length > 0 ? [`  Still inbound: ${game.threats.map((threat) => threat.source.name).join(", ")}`] : []),
    "",
    ...technology(game),
    "",
    `FERMI PARADOX EVIDENCE (${totalEvidence(game)}/${EVIDENCE_GOAL})`,
    `  Extinction cases: ${evidence.extinction_evidence}`,
    `  Hostile encounters: ${evidence.dark_forest_evidence}`,
    `  Peaceful contacts: ${evidence.cooperation_evidence}`,
    `  Great Filter evidence: ${evidence.great_filter_evidence}`,
    "",
    `SWAN SONGS RECOVERED (${songs.length})`,
    ...(songs.length > 0 ? songs.map((song) => `  - ${song.system_name}: ${song.category}`) : ["  None."]),
    "",
    "GENESIS PROJECT",
    `  ${english(genesisSummary(game.genesis)).replaceAll("\n", "\n  ")}`,
    "",
    "WOW! SIGNAL",
    `  ${wowDecision(game)}`,
    "",
    `ACHIEVEMENTS (${game.achievements.length})`,
    `  ${game.achievements.join(", ") || "None."}`,
    "",
    "SCORE",
    ...Object.entries(scoreParts(game)).map(([label, value]) => row(label, value)),
    row("TOTAL", score(game)),
    LINE,
  ].join("\n");
}
