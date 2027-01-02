/** A game on its first day: 1977, five stars, and what was known by then. */
import { Bank } from "./bank";
import { allCrises } from "./crises";
import { beginScenario, type Scenario } from "./demo";
import { newDirector } from "./director";
import { inForce } from "./discoveries";
import { STATS, type Game, type GameData, type Stat } from "./game";
import { noGenesis } from "./genesis";
import { noIntegration } from "./integration";
import type { PyRandom } from "./random";
import { firstStars } from "./sky";
import { noSwanSongs } from "./swanSongs";
import { techTree } from "./techTree";
import { START_YEAR } from "./time";
import { grantActionPoints } from "./turn";
import { noWow } from "./wow";
import type { WorldName } from "./worlds";

/** What was there before the burst of 1977. */
const KNOWN_BEFORE = ["arecibo_telescope", "drake_equation", "project_ozma", "signal_processing_basic", "voyager_golden_record"];

/** A game with nothing in it yet, for a new one or a saved one to fill. */
export function emptyGame(data: GameData, stream: PyRandom, seed: number | null, historySeed: number, world: WorldName): Game {
  return {
    data,
    stream,
    writer: new Bank(data.bank, stream),
    seed,
    civ_seed_base: historySeed,
    world,
    scenario: null,
    state: {
      generation: 1,
      start_year: START_YEAR,
      funding: 50,
      research_points: 0,
      message_quality: 1,
      public_support: 50,
      knowledge_base: 10,
      game_over: false,
      game_over_reason: "",
      victory: false,
      philosophical_victory: false,
      self_destruct_risk: 0,
      ecological_risk: 0,
      action_points: 0,
      max_action_points: 0,
      ap_modifier: 0,
      advisor_consulted_this_gen: false,
      broadcast_radius: 0,
      leakage_multiplier: 1,
      actions_this_generation: 0,
      idle_generations: 0,
      news_this_generation: 0,
      quiet_generations: 0,
      talks_this_generation: 0,
      talks_in_a_row: 0,
      pledge_due_gen: null,
      pledge_found: 0,
    },
    flags: {
      passive_defense_bonus: 1,
      von_neumann_defense_bonus: 1,
      warning_time_bonus: 0,
      has_backup_colonies: false,
      cloaking_active: false,
      ai_advisor_unlocked: false,
      can_contact_post_biological: false,
      ultimate_survival: false,
      has_solar_sails: false,
      has_laser_sails: false,
      message_delivery_speed: 1,
      has_fusion_propulsion: false,
      can_send_heavy_probes: false,
    },
    undiscovered: [],
    unlisted: new Map(),
    stars: new Map(),
    directors: [],
    technologies: techTree(data.technologies),
    active_doctrines: [],
    threats: [],
    info_attacks: [],
    leakage_history: [],
    launches: [],
    wow: noWow(),
    swan_songs: noSwanSongs(),
    scanned: new Set(),
    integration: noIntegration(),
    discoveries: inForce(data.discoveries),
    probes: [],
    crises: allCrises(data),
    pending_crisis: null,
    evidence: { extinction_evidence: 0, dark_forest_evidence: 0, cooperation_evidence: 0, great_filter_evidence: 0 },
    genesis: noGenesis(),
    stats: Object.fromEntries(STATS.map((name) => [name, 0])) as Record<Stat, number>,
    achievements: [],
    log: [],
    message: "",
    events: [],
  };
}

/** The same seed is the same game. Without one the stream goes on from where it is. */
export function newGame(data: GameData, stream: PyRandom, seed: number | null, historySeed: number, world: WorldName, scenario?: Scenario): Game {
  if (seed !== null) stream.seed(seed);
  const game = emptyGame(data, stream, seed, historySeed, world);
  firstStars(game);
  game.directors.push(newDirector(stream, 1));
  for (const id of KNOWN_BEFORE) {
    const tech = game.technologies.get(id);
    if (tech) tech.researched = tech.is_legacy = true;
  }
  grantActionPoints(game);
  if (scenario) beginScenario(game, scenario);
  game.events = [];
  return game;
}
