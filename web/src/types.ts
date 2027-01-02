/**
 * The Python/JavaScript contract, hand-written from `docs/reference/web_contract.md`.
 *
 * `src/web_api.py` is the only producer of these values and that document is the
 * specification for both sides; when the engine changes, the document changes first
 * and this file follows it. Everything here describes JSON that has already been
 * parsed - no Pyodide proxies, no engine objects.
 */

/* -------------------------------------------------------------- text references */

/**
 * One value a text reference carries (DEMO_PLAN 5.7, docs/reference/web_contract.md 8). A
 * string is shown as written, a number in the language's format; a nested reference is
 * rendered first and a list item by item. What a value *means* (a star, a year, a technology
 * id) is said by the placeholder in the catalogue string, never by the engine.
 */
export type TextParam = string | number | boolean | null | TextRef | TextParam[];

export type TextParams = { [name: string]: TextParam };

/** A player-facing text as a catalogue key plus parameters: `t(ref.key, ref.params)`. */
export interface TextRef {
  key: string;
  params?: TextParams;
}

/**
 * A bank text (a reply, a WOW text, the director's draft) by its opaque id. A `template_id`
 * is itself a catalogue key, so it renders with `t(template_id, params)`; it names nothing
 * hidden (no strategy, category or civilization type).
 */
export interface TemplateRef {
  template_id: string;
  params?: TextParams;
}

/**
 * The rule of 5.7 for every English field the engine composes: beside `<field>` it sends
 * `<field>_key` and `<field>_params`. The fields the plan names are declared where they
 * belong; this pattern lets a field the plan missed get its reference the same way without
 * this file changing again.
 */
export interface Keyed {
  [key: `${string}_key`]: string | undefined;
  [params: `${string}_params`]: TextParams | undefined;
}

/* -------------------------------------------------------------- actions */

export type ActionId =
  | "send_message"
  | "focus_research"
  | "public_outreach"
  | "research_tech"
  | "choose_doctrine"
  | "advance_generation"
  | "defend"
  | "consult_advisor"
  | "listen_swan_song"
  | "genesis_seed"
  | "respond_event"
  | "wow_reply"
  | "wow_silent"
  | "compose_director_message"
  | "summary"
  | "help"
  | "undo"
  | "demo_replay";

/** Parameter names the UI must collect for an action (`ViewState.actions[].needs`). */
export type ParamName = "system" | "text" | "tech" | "threat" | "defense" | "choice";

/** The three protocols `defend` accepts. */
export type DefenseKind = "emergency" | "evacuate" | "diplomacy";

/** Integers may travel as JSON numbers or as decimal strings (docs/reference/web_contract.md 2). */
export type IntParam = number | string;

export interface ActionParams {
  /** `system` is the system *name* (`ViewState.systems[].name`), never an index. */
  send_message: { system: string; text?: string };
  focus_research: { system: string };
  /** `pledge`: promise discoveries for a larger gain (`ActionSpec.pledge` says on what terms). */
  public_outreach: { pledge?: boolean };
  research_tech: { tech: string };
  choose_doctrine: { tech: string; choice: IntParam };
  advance_generation: Record<string, never>;
  /** `threat` is 0-based: `ViewState.threats[i].index - 1`. */
  defend: { threat: IntParam; defense: DefenseKind };
  consult_advisor: Record<string, never>;
  listen_swan_song: { system: string };
  genesis_seed: { system: string };
  /** `choice` indexes `ViewState.pending_event.choices`. */
  respond_event: { choice: IntParam };
  wow_reply: { text?: string };
  wow_silent: Record<string, never>;
  compose_director_message: Record<string, never>;
  summary: Record<string, never>;
  help: Record<string, never>;
  /** Steps one action back (docs/reference/web_contract.md 7); never takes parameters. */
  undo: Record<string, never>;
  /**
   * Debug only (DEMO_PLAN 5.3): replay the demo scenario's recorded reference line of play
   * up to the start of `generation`. Refused outside the scenario.
   */
  demo_replay: { generation: IntParam };
}

/** The action bar: what the engine offers now. The six ungated actions are never listed. */
export interface ActionSpec extends Keyed {
  id: ActionId;
  /** English; render the label from `id`. */
  label: string;
  cost: string;
  cost_key?: string;
  cost_params?: TextParams;
  needs: ParamName[];
  /** `public_outreach` only: points of public support the campaign would add now. */
  support_gain?: number;
  /** `public_outreach` only: what a promise of discoveries would bring; null while one is open. */
  pledge?: { support_gain: number; loss: number; needed: number; year: number } | null;
}

/* -------------------------------------------------------------- events */

export type AttackType =
  | "fleet"
  | "laser_sail_probe"
  | "fusion_strike"
  | "wow_fleet"
  | "genesis_fleet"
  | "mirror_fleet";

export type InfoAttackType =
  | "corrupted_technology"
  | "societal_manipulation"
  | "false_hope_signal"
  | "philosophical_weapon";

export type GameEventKind =
  | "generation_start"
  | "crisis"
  | "bonus"
  | "response_received"
  | "system_discovered"
  | "attack_warning"
  | "attack_resolved"
  | "info_attack"
  | "philosophical_event"
  | "briefing"
  | "fermi_evidence"
  | "achievement"
  | "genesis"
  | "victory"
  | "wow"
  | "game_over"
  | "sky_change";

/** What kind of drift `sky_change` reports (docs/reference/web_contract.md 5). */
export type SkyChangeKind = "stage_up" | "silence" | "extinction" | "activity";

interface GameEventBase<K extends GameEventKind, D> {
  kind: K;
  /**
   * The engine's English sentence, sometimes multi-line with emoji. Render from `kind` and
   * `data` (or from `text_key`) instead; this stays for the allow-listed kinds only (5.7).
   */
  text: string;
  /** Beside every text the engine composed from a key (web_contract.md 8). */
  text_key?: string;
  text_params?: TextParams;
  data: D;
  /** The generation the event was emitted in. */
  generation: number;
}

/** Why a fleet left: our message, a trap behind a friendly reply, our leakage, an ark's world. */
export type LaunchCause = "message" | "trap" | "leakage" | "genesis" | "none";

export type GameEvent =
  | GameEventBase<"generation_start", { year: number }>
  | GameEventBase<"crisis", { system?: string }>
  | GameEventBase<"bonus", { system?: string }>
  | GameEventBase<
      "response_received",
      { system: string; text: string; first: boolean; knowledge_gain?: number; template_id?: string; params?: TextParams }
    >
  | GameEventBase<"system_discovered", { system: string; distance: number }>
  | GameEventBase<
      "attack_warning",
      { system: string; arrival_gen: number; eta: number; attack_type: AttackType; cause?: LaunchCause }
    >
  | GameEventBase<
      "attack_resolved",
      {
        system: string;
        support_loss: number;
        funding_loss: number;
        severity: string;
        attack_type?: AttackType;
        actions_taken_ids?: string[];
        damage_reduction_pct?: number;
        /** What kept a devastating strike from ending the game. */
        saved_by?: "none" | "defenses" | "colonies" | "evacuation";
      }
    >
  | GameEventBase<"info_attack", { system: string; attack_type: InfoAttackType }>
  | GameEventBase<"philosophical_event", { event_id: string }>
  /** The mission analyst's unasked briefing after 2, 4, 6 ... generations with no player action. */
  | GameEventBase<"briefing", { idle_generations: number }>
  | GameEventBase<
      "fermi_evidence",
      { kind: string; amount: number; total: number; reason: string; reason_key?: string; reason_params?: TextParams }
    >
  /** `id` is the achievement's stable id; `name` is its English name. */
  | GameEventBase<"achievement", { name: string; id?: string }>
  | GameEventBase<"genesis", { system: string; stage?: string; outcome?: "ally" | "hostile" }>
  | GameEventBase<"victory", { contacts?: string[]; explanation?: string; explanation_key?: string; explanation_params?: TextParams }>
  | GameEventBase<"wow", Record<string, never>>
  | GameEventBase<"game_over", { reason: string; reason_key?: string; reason_params?: TextParams }>
  /**
   * New light from a studied system (knowledge >= 20) shows it changed: a stage advance, a
   * fall into silence (an automated beacon still carries), an extinction (nothing followed),
   * or first activity where the sky was quiet. Emitted at the start of `advance_generation`,
   * before replies are delivered; never a modal, always a journal line plus a brief flash on
   * the star (docs/reference/web_contract.md 5).
   */
  | GameEventBase<"sky_change", { system: string; observed_year: number; change: SkyChangeKind; observed_stage?: string }>;

/** The plan renders these as a modal; every other kind is a journal line. */
export const MODAL_EVENT_KINDS: readonly GameEventKind[] = [
  "wow",
  "victory",
  "game_over",
  "attack_warning",
  "philosophical_event",
  "attack_resolved",
  "briefing",
];

/* -------------------------------------------------------------- view state */

export interface Director {
  /** A person's name: shown as written in every language (`data-verbatim`). */
  name: string;
  traits: string[];
  /** Trait ids, aligned with `traits`. */
  trait_ids?: string[];
  skills: { diplomacy: number; science: number; administration: number };
}

export interface ProgramStatus extends Keyed {
  action_points: number;
  max_action_points: number;
  /** 0-100; below 20 ends the game. */
  funding: number;
  /** 0-100; below 10 ends the game. */
  public_support: number;
  knowledge_base: number;
  research_points: number;
  /** RP income per generation, after the integration efficiency modifier. */
  passive_rp: number;
  /** 1 + highest researched tier (1-6). */
  tech_level: number;
  self_destruct_risk: number;
  ecological_risk: number;
  /** Leakage front in light-years, growing 25 LY per generation. */
  broadcast_radius: number;
  /** 1.0 = full leakage, 0.0 = silence. */
  leakage_multiplier: number;
  /** 0-1; tier 5 research needs 0.40. */
  integration_level: number;
  integration_status: string;
  integration_status_key?: string;
  integration_status_params?: TextParams;
}

/** What the player may know about a message we sent. See web_contract.md §6. */
export type MessageFate = "in_flight" | "replied" | "nobody" | "unanswered";

export interface SentMessage {
  text: string;
  generation: number;
  arrival_gen: number;
  /** In-game year an answer would arrive: send year + 2 x distance. */
  expected_reply_year?: number;
  /**
   * Year an observation explains a silence - null until that year has come. The engine knows
   * when a target will be gone before our signal lands; the player must not, so this stays
   * null (and `fate` stays "in_flight") until the light of that death has actually arrived.
   */
  explanation_year?: number | null;
  fate?: MessageFate;
  /**
   * The year of the generation in which a fleet launched on reading this message would land
   * (DEMO_PLAN 5.3): never earlier than send year + 11 x distance. Arithmetic of the send
   * generation and the distance only, so it is present whatever the fate.
   */
  all_clear_year?: number;
}

/**
 * One dated entry of a system's observation history (`systems[].observations[]`): what the
 * light arriving in `year` showed, and when it left. Written by Focus Research and by every
 * generation whose new light changed something for a system at 20%+ knowledge.
 */
export interface Observation extends Keyed {
  /** The in-game year we looked (when this entry was recorded) - the Earth-frame year to show
   * for "last change seen", never `observed_year`, which is the far side's own year. */
  year: number;
  /** The year the light that produced this observation left the system. */
  observed_year: number;
  /** One line, e.g. "digital era, cautious" or "Silent for 0 years." */
  summary: string;
  summary_key?: string;
  summary_params?: TextParams;
  /** True only when this entry came from an actual sky change; false (or absent, on an older
   * save) for a routine research check that found nothing new. "Last change seen" must only
   * ever read a `changed: true` entry. */
  changed?: boolean;
}

export interface StarSystem extends Keyed {
  /** 1-based position: the console's menu number. */
  index: number;
  /** The id used in action parameters. */
  name: string;
  distance: number;
  spectral_type: string | null;
  ra: number | null;
  dec: number | null;
  /** 0-100; 0 hides the description, 20 reveals a civilization, 30 enables swan songs. */
  knowledge: number;
  description: string;
  description_key?: string;
  description_params?: TextParams;
  round_trip_generations: number;
  /**
   * The year the light we are looking at left this system (`year - round(distance)`).
   * Everything `description` says describes the system in *that* year - show it as
   * "observed as of {observed_year}". It can be at or below zero for a distant source, which
   * `formatYear` writes as "{n} BC".
   */
  observed_year: number;
  /** The dated history of what this system's light has shown, oldest first (at most 30 kept). */
  observations: Observation[];
  messages_sent: SentMessage[];
  responses: string[];
  /** The bank reference of each reply, aligned with `responses`. */
  response_refs?: TemplateRef[];
  /** The next generation an answer *could* arrive: from our messages, not from a known reply. */
  next_reply_window_gen: number | null;
  contacted: boolean;
  is_seeded: boolean;
}

export interface CatalogInfo {
  known: number;
  total: number;
  /** Not yet resolved, whether or not the telescopes can reach them. */
  undiscovered: number;
  discovery_chance: number;
  /**
   * How far the telescopes resolve a new star, in LY, from the highest researched Detection
   * tier (0 -> 20, 1 -> 35, 2 -> 60, 3 -> 100). `null` means the whole catalogue is in range.
   */
  reach_ly: number | null;
  /** Of `undiscovered`, how many are inside `reach_ly`; the rest await a deeper tier. */
  within_reach: number;
}

export interface Threat {
  /** 1-based; `defend` takes `index - 1`. */
  index: number;
  source: string;
  attack_type: AttackType;
  type_label: string;
  /** Generations remaining; 0 = arriving. */
  eta: number;
  arrival_gen: number;
  arrival_year: number;
  source_distance: number;
  /** A `CivilizationStage` name, or "UNKNOWN". */
  enemy_stage: string;
  defense_pct: number;
  actions_taken: string[];
  /** Defence ids (`emergency`, `evacuate`, `diplomacy`), aligned with `actions_taken`. */
  actions_taken_ids?: string[];
  /** The year the fleet left its star, recorded when the engine scheduled the launch. */
  launch_year?: number;
  /** `launch_year` plus the light-time, rounded up; never later than the current year. */
  launch_seen_year?: number;
  /**
   * Where the fleet must be now, in light-years from Earth, one decimal: `source_distance`
   * minus speed x years since `launch_year`, never below 0. Inferred, not seen.
   */
  inferred_distance_ly?: number;
  /** While an offer of peace is on its way: when the fleet would be seen to turn; null otherwise. */
  peace_answer_gen?: number | null;
  peace_answer_year?: number | null;
}

export interface Technology extends Keyed {
  id: string;
  name: string;
  tier: number;
  cost: number;
  /** What it would take now: the listed cost with the director's skill and any discount in. */
  cost_now?: number;
  description: string;
  /** e.g. "Unlocks Gen 4+ (Year 2052). Launched 2015." */
  year_context: string;
  year_context_key?: string;
  year_context_params?: TextParams;
  /** null when researchable now, otherwise the reason it is locked. */
  locked: string | null;
  locked_key?: string;
  locked_params?: TextParams;
}

export interface Technologies {
  /** Technology ids, including the five pre-1977 legacy ones. */
  researched: string[];
  available: Technology[];
}

export interface FermiEvidence {
  extinction_evidence: number;
  dark_forest_evidence: number;
  cooperation_evidence: number;
  great_filter_evidence: number;
  total: number;
  /** Always 15. */
  goal: number;
}

export interface GenesisWorld {
  system_name: string;
  seed_gen: number;
  arrival_gen: number;
  /** 0 = in transit ... 4 = spacefaring. */
  evolution_stage: number;
  is_hostile: boolean;
  is_destroyed: boolean;
  resolved: boolean;
  outcome: string | null;
}

export interface GenesisInfo extends Keyed {
  unlocked: boolean;
  /** Multi-line status text. */
  summary: string;
  worlds: GenesisWorld[];
  /** System names an ark may be launched at (sterile, habitable, unseeded, not the WOW!
   *  source); the Genesis picker must list exactly these, in this order. */
  targets: string[];
}

export interface PendingEventChoice extends Keyed {
  name: string;
  description: string;
}

/** The philosophical crisis that blocks `advance_generation` until it is answered. */
export interface PendingEvent extends Keyed {
  id: string;
  name: string;
  description: string;
  choices: PendingEventChoice[];
}

/** An entry of `data/discoveries.json`; its words are `discovery.<id>.*` in the catalogue. */
export interface Discovery {
  id: string;
  /** Of publication. */
  year: number;
  status: "measured" | "proved" | "claimed" | "disputed" | "refuted";
  /** Whether it acts in this game: a game keeps the entries it began with. */
  in_force: boolean;
  probe_report_year: number | null;
}

/** What moves public support at the end of this generation (`ViewState.public_interest`). */
export interface PublicInterest {
  /** Whether something the public counts as a discovery has happened in this generation. */
  news: boolean;
  quiet_generations: number;
  /** Support lost at the handover if nothing happens; 0 once the rule no longer applies. */
  quiet_loss: number;
  /** Support above 50 that wears off at the handover. */
  fade_loss: number;
  talks_in_a_row: number;
  pledge: { year: number; found: number; needed: number } | null;
}

export interface WowState {
  decided: boolean;
  replied: boolean;
  outcome: null | "silence" | "friendly" | "hostile";
  /** Where our 1977 reply is going; null when none was sent and once the outcome is known. */
  source?: string | null;
  /** The year it lands there. */
  arrival_year?: number | null;
  /** The year an answer to it could first be back. */
  expected_reply_year?: number | null;
}

/** One thing the player did this generation (`ViewState.generation_log`). */
export interface GenerationLogEntry extends Keyed {
  /** The action id it came from, e.g. "send_message". */
  action: string;
  /** The sentence to show, e.g. "Sent message to Proxima Centauri". */
  summary: string;
  summary_key?: string;
  summary_params?: TextParams;
  /** A short cost string, e.g. "1 AP"; may be empty. */
  cost: string;
}

/** What `demo.still_in_flight[]` may hold (DEMO_PLAN 5.3). */
export type StillInFlightKind = "message" | "reply_window" | "all_clear" | "fleet" | "ark" | "wow_reply";

export interface StillInFlightItem {
  kind: StillInFlightKind;
  /** A name from `systems[]`. */
  system: string;
  year: number;
}

/** The demo scenario's block of `ViewState`; `null` outside the scenario. */
export interface DemoInfo {
  /** `"first_300_years"`. */
  scenario: string;
  /** 12. */
  last_generation: number;
  /** True once generation 13 is reached; then only `summary` and `help` are offered. */
  ended: boolean;
  /** Derived from the rest of `ViewState` and nothing else; the end card reads it. */
  still_in_flight: StillInFlightItem[];
}

/** messages_sent, responses_received, attacks_scheduled, ... (all ints). */
export type GameStats = Record<string, number>;

/** Produced by `ContactProgram.view_state()`; nothing hidden ever appears here. */
export interface ViewState extends Keyed {
  /** 1-based; one generation = 25 years. */
  generation: number;
  /** `start_year + (generation - 1) * 25`. */
  year: number;
  /** Always 1977. */
  start_year: number;
  director: Director;
  status: ProgramStatus;
  active_doctrines: string[];
  /** Doctrine ids, aligned with `active_doctrines`. */
  active_doctrine_ids?: string[];
  /**
   * Every permanent modifier in force, as short display lines the engine wrote
   * (`ContactProgram.active_effects()`). Display only - never parse these.
   */
  active_effects: string[];
  /** The reference of each line of `active_effects`, in the same order. */
  effect_keys?: TextRef[];
  /** Known star systems, in discovery order. */
  systems: StarSystem[];
  catalog: CatalogInfo;
  threats: Threat[];
  technologies: Technologies;
  fermi_evidence: FermiEvidence;
  contacts: number;
  /** Civilizations that have to answer for the contact victory; depends on the world. */
  contacts_goal: number;
  /** How many neighbours there are. */
  world: WorldName;
  victory: boolean;
  philosophical_victory: boolean;
  genesis: GenesisInfo;
  /**
   * Systems a deep scan may be pointed at: studied to 20 % knowledge or more (the level at
   * which `systems[].description` says EXTINCT), known to be extinct, not already scanned to
   * a null result, not already recovered. The swan-song picker lists exactly these - whether
   * a system holds an archive is what the scan is for, so the list never says how many exist.
   */
  swan_song_targets: string[];
  pending_event: PendingEvent | null;
  wow: WowState;
  /** Absent in a state drawn by an older engine. */
  public_interest?: PublicInterest;
  /** The register of discoveries as published by this year; absent in a state drawn by an older engine. */
  discoveries?: Discovery[];
  achievements: string[];
  /** Achievement ids, aligned with `achievements`. */
  achievement_ids?: string[];
  stats: GameStats;
  /**
   * What the player has done in the current generation, oldest first. The engine writes it
   * and empties it in `advance_generation`; display only.
   */
  generation_log: GenerationLogEntry[];
  actions: ActionSpec[];
  game_over: boolean;
  /** Empty while playing. */
  game_over_reason: string;
  game_over_reason_key?: string;
  game_over_reason_params?: TextParams;
  /**
   * The demo scenario, or `null` in an ordinary game. Optional only so a save or a fixture
   * written before the field existed still type-checks.
   */
  demo?: DemoInfo | null;
}

/* -------------------------------------------------------------- perform */

export interface DoctrineOption {
  index: number;
  name: string;
  description: string;
}

/** The follow-up `research_tech` asks for; answer it with `choose_doctrine`. */
export interface DoctrineNeeds {
  kind: "doctrine";
  tech_id: string;
  name: string;
  description: string;
  options: DoctrineOption[];
}

export type PerformNeeds = DoctrineNeeds;

/** The `data` payloads of the actions that carry one (docs/reference/web_contract.md 3). */
export interface PerformData {
  wow_reply: {
    /** The whole stored reply (<= 500 characters); `message_full` is the same text. */
    message: string;
    message_full: string;
    /** The first 100 characters plus "...", as the console prints it. */
    excerpt: string;
    arrival_gen: number;
    response_gen: number;
    replied: true;
    /** The bank reference of the standard reply; absent for the player's own words. */
    template_id?: string;
    params?: TextParams;
  };
  wow_silent: { replied: false; attack_damage_reduction: number };
  compose_director_message: { draft: string; template_id?: string; params?: TextParams };
  summary: { score: number; score_breakdown: Record<string, number> };
  help: { ai: string };
}

/** The state of the session's undo stack after an action (docs/reference/web_contract.md 7). */
export interface UndoInfo {
  available: boolean;
  depth: number;
}

export interface PerformResult extends Keyed {
  /** True when the engine applied the action; a refusal is false with the engine's message. */
  ok: boolean;
  message: string;
  message_key?: string;
  message_params?: TextParams;
  /** Emitted by this action only, in order. */
  events: GameEvent[];
  /** null only when no game is in progress. */
  state: ViewState | null;
  needs: PerformNeeds | null;
  /**
   * Always sent by the current facade, so the UI can enable "Undo last" without a second
   * call. Optional here only so an older engine build cannot break the front-end.
   */
  undo?: UndoInfo;
  /** Present only for the actions listed in `PerformData`. */
  data?: Record<string, unknown>;
}

/** A `perform` result whose `data` is the payload of a known action. */
export type PerformResultOf<A extends ActionId> = A extends keyof PerformData
  ? PerformResult & { data: PerformData[A] }
  : PerformResult;

/* -------------------------------------------------------------- worker protocol */

export type { WorldName } from "./core/worlds";
import type { WorldName } from "./core/worlds";

/** Which engine plays: Python in Pyodide, or the core of `src/core/` (docs: web/README.md). */
export type CoreName = "python" | "ts";

export type EngineMethod = "new_game" | "load" | "save" | "state" | "perform";

export interface WorkerRequest {
  id: number;
  method: EngineMethod;
  /** Strings only: the Python side is called with string arguments (plan 3). */
  args: string[];
}

export interface WorkerResponse {
  id: number;
  /** The raw JSON string the Python facade returned. */
  result?: string;
  error?: string;
}

export interface ProgressMessage {
  type: "progress";
  stage: string;
  /** 0-100. */
  pct: number;
}

export interface AssetSize {
  name: string;
  /** Bytes over the wire (0 when the browser hides it). */
  transferBytes: number;
  /** Bytes after decompression. */
  encodedBytes: number;
}

export interface ReadyMessage {
  type: "ready";
  core: CoreName;
  startupMs: number;
  /** What the Python engine came with; the TypeScript core has nothing to add. */
  python?: { version: string; pyodideVersion: string; engineZipBytes: number; assets: AssetSize[] };
}

export interface FailedMessage {
  type: "failed";
  stage: string;
  error: string;
}

export type WorkerMessage = ProgressMessage | ReadyMessage | FailedMessage | WorkerResponse;
