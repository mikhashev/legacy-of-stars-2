/**
 * The core as the interface calls it: a session holds one game and everything crosses as JSON
 * text, with the same calls and answers as `GameSession` of `src/web_api.py`, where the rules of
 * answering are explained. No rule of the game is here.
 */
import { consultAdvisor } from "./advisor";
import { answerCrisis } from "./crises";
import { defendAgainst } from "./defenses";
import { DEMO, referenceLine } from "./demo";
import { contactsGoal, demoEnded, director, starNotFound, yearNow, type Game, type GameData, type GameEvent } from "./game";
import { sendArk } from "./genesis";
import { readGame, writeGame } from "./gameSave";
import { helpText } from "./help";
import { publicOutreach } from "./interest";
import { excerpt, focusResearch, sendMessage } from "./messages";
import { newGame } from "./newGame";
import { first, strip, toInt, toJson } from "./python";
import type { PyRandom, RandomState } from "./random";
import { chooseDoctrine, research } from "./research";
import { isObject } from "./saved";
import { listenForSwanSong } from "./scans";
import { report, score, scoreParts } from "./summary";
import { doctrineId, type Tech } from "./techTree";
import { english, fields, restore, templateFields, text, type Ref, type Words } from "./textkeys";
import type { Defense } from "./threats";
import { START_YEAR, yearOfGeneration } from "./time";
import { advanceGeneration } from "./turn";
import { offers, viewOf } from "./view";
import { WOW_ARRIVAL_GENERATION, WOW_RESPONSE_GENERATION, replyToWow, staySilent } from "./wow";
import { CROWDED, WORLDS, WORLD_NAMES } from "./worlds";

/** A call that could not be made. The words are for the player. */
export class Refusal extends Error {
  constructor(
    readonly words: Words,
    options?: ErrorOptions,
  ) {
    super(english(words), options);
    this.name = "Refusal";
  }
}
/** A parameter is missing, of another kind or out of range: the words are for a developer. */
class ParamError extends Error {}

interface Answer {
  ok: boolean;
  /** Without it the game's own last message is given. */
  message?: Words;
  needs?: Record<string, unknown>;
  data?: Record<string, unknown>;
}
type Params = Readonly<Record<string, unknown>>;

const FORMAT_VERSION = 1;
const WOW_LETTER_MAX = 500;
const UNDO_MAX = 20;
const DEFENSES: readonly Defense[] = ["emergency", "evacuate", "diplomacy"];
const NO_GAME = "no game in progress: call new_game() or load() first";

/** Taken whatever is offered now. */
const ALWAYS = new Set(["wow_reply", "wow_silent", "compose_director_message", "choose_doctrine", "summary", "help", "undo", "demo_replay"]);
const AFTER_THE_END = new Set(["summary", "help", "demo_replay"]);
/** Nothing to step back over: they change nothing, or end what could be taken back. */
const NOT_UNDONE = new Set(["advance_generation", "help", "summary", "compose_director_message", "undo", "demo_replay"]);

// ---------------------------------------------------------------------------------- parameters

function parse(params: unknown): Params {
  let found = params ?? {};
  if (typeof found === "string") {
    try {
      found = (found === "" ? {} : JSON.parse(found)) ?? {};
    } catch (error) {
      throw new ParamError(`params is not valid JSON (${(error as Error).message})`);
    }
  }
  if (!isObject(found)) throw new ParamError("params must be a JSON object");
  return found;
}

function needText(params: Params, name: string): string {
  const value = params[name];
  if (typeof value !== "string" || strip(value) === "") throw new ParamError(`missing or invalid parameter '${name}' (expected a non-empty string)`);
  return value;
}

function needWhole(params: Params, name: string): number {
  const value = params[name];
  const number = typeof value === "string" ? toInt(value) : value;
  if (typeof number !== "number" || !Number.isInteger(number)) throw new ParamError(`missing or invalid parameter '${name}' (expected an integer)`);
  return number;
}

function needPlace(params: Params, name: string, count: number): number {
  const at = needWhole(params, name);
  if (at < 0 || at >= count) throw new ParamError(`parameter '${name}' must be between 0 and ${count - 1}`);
  return at;
}

function anyText(params: Params, name: string): string {
  const value = params[name] ?? "";
  if (typeof value !== "string") throw new ParamError(`parameter '${name}' must be a string`);
  return value;
}

function needTech(game: Game, params: Params): Tech {
  const id = needText(params, "tech");
  const tech = game.technologies.get(id);
  if (!tech) throw new ParamError(`unknown technology '${id}'`);
  return tech;
}

// ---------------------------------------------------------------------------------- the actions

const spends = (game: Game, act: () => void): Answer => {
  const before = game.state.action_points;
  act();
  return { ok: game.state.action_points < before };
};
const refuse = (message: Words): Answer => ({ ok: false, message });

function doctrineToChoose({ id, name, entry, doctrines }: Tech): Record<string, unknown> {
  const { name: title = name, description = "" } = entry.doctrine_choice ?? {};
  const options = doctrines.map((option, index) => ({ index, name: option.name, description: option.description ?? "" }));
  return { kind: "doctrine", tech_id: id, name: title, description, options };
}

const decided = (): Answer => refuse(text("message.wow.decided", "Earth's 1977 decision has already been made."));

/** What each action does; `ok` says whether the game changed, or the question was answered. */
const ACTIONS: Record<string, (game: Game, params: Params) => Answer> = {
  send_message(game, params) {
    const system = needText(params, "system");
    const letter = anyText(params, "text");
    const before = game.stats.messages_sent;
    sendMessage(game, system, letter);
    return { ok: game.stats.messages_sent > before };
  },
  focus_research: (game, params) => spends(game, () => focusResearch(game, needText(params, "system"))),
  public_outreach: (game, params) => spends(game, () => publicOutreach(game, params.pledge === true)),
  listen_swan_song: (game, params) => spends(game, () => listenForSwanSong(game, needText(params, "system"))),
  research_tech(game, params) {
    const tech = needTech(game, params);
    if (tech.researched) return refuse(text("message.research.already", `${tech.name} is already researched.`, { tech: tech.id }));
    const asks = research(game, tech);
    return { ok: tech.researched, ...(asks ? { needs: doctrineToChoose(tech) } : {}) };
  },
  choose_doctrine(game, params) {
    const tech = needTech(game, params);
    const { id, name, doctrines, chosen_doctrine: chosen } = tech;
    if (doctrines.length === 0) return refuse(text("message.doctrine.not_offered", `${name} has no doctrine choice.`, { tech: id }));
    if (chosen) {
      const words = `A doctrine is already in force for ${name}: ${chosen}.`;
      return refuse(text("message.doctrine.in_force", words, { tech: id, doctrine: doctrineId(game.technologies, chosen) ?? chosen }));
    }
    chooseDoctrine(game, tech, needPlace(params, "choice", doctrines.length));
    return { ok: true };
  },
  advance_generation(game) {
    if (game.pending_crisis) {
      game.message = text("message.advance.event_pending", "A philosophical crisis demands a decision before this generation can end (action 'respond_event').");
      return { ok: false };
    }
    advanceGeneration(game);
    const { generation } = game.state;
    const year = yearNow(game);
    // The game's own message, for a doctrine chosen next is added to it.
    game.message = text("message.advance.done", `Advanced to Generation ${generation} (Year ${year}).`, { generation, year });
    return { ok: true };
  },
  defend(game, params) {
    const threat = game.threats[needPlace(params, "threat", game.threats.length)]!;
    const wanted = strip(needText(params, "defense")).toLowerCase();
    const by = DEFENSES.find((defense) => defense === wanted);
    if (!by) throw new ParamError(`parameter 'defense' must be one of: ${DEFENSES.join(", ")}`);
    const before = threat.defensive_actions_taken.length;
    defendAgainst(game, threat, by);
    return { ok: threat.defensive_actions_taken.length > before };
  },
  consult_advisor(game) {
    const before = game.state.advisor_consulted_this_gen;
    consultAdvisor(game);
    return { ok: game.state.advisor_consulted_this_gen && !before };
  },
  genesis_seed(game, params) {
    const system = needText(params, "system");
    const star = game.stars.get(system);
    if (star) return { ok: sendArk(game, star) };
    game.message = starNotFound(system);
    return { ok: false };
  },
  respond_event(game, params) {
    answerCrisis(game, needPlace(params, "choice", game.pending_crisis!.choices.length));
    return { ok: true };
  },
  wow_reply(game, params) {
    if (game.wow.decided) return decided();
    replyToWow(game, first(anyText(params, "text"), WOW_LETTER_MAX));
    const { wow_reply_message: sent } = game.wow;
    const said = excerpt(english(sent), 100);
    const standard = templateFields(sent);
    const [arrival, response] = [WOW_ARRIVAL_GENERATION, WOW_RESPONSE_GENERATION];
    const words = `November 1977 - Reply Transmitted

Message: "${said}"

Target: Chi Sagittarii region (~1,800 LY)
ETA: Generation ${arrival} (Year ${yearOfGeneration(arrival)})
Response ETA: Generation ${response} (Year ${yearOfGeneration(response)})

The die is cast. Future generations will learn the truth.
+100 Research Points
+10% Public Support`;
    const message = text("message.wow.replied", words, {
      excerpt: said,
      standard: standard.template_id !== undefined,
      arrival_generation: arrival,
      arrival_year: yearOfGeneration(arrival),
      response_generation: response,
      response_year: yearOfGeneration(response),
      rp: 100,
      support: 10,
    });
    return { ok: true, message, data: { message: sent, message_full: sent, excerpt: said, arrival_gen: arrival, response_gen: response, replied: true, ...standard } };
  },
  wow_silent(game) {
    if (game.wow.decided) return decided();
    staySilent(game);
    const words = `November 1977 - Silence Maintained

Earth chooses caution over contact.
The WOW! Signal remains unexplained.
Humanity stays hidden in the dark.

Defensive Mindset: -15% attack damage (permanent)
Achievement Unlocked: Silent Wisdom`;
    const message = text("message.wow.silent", words, { percent: 15, achievement: "silent_wisdom" });
    return { ok: true, message, data: { replied: false, attack_damage_reduction: game.wow.attack_damage_reduction } };
  },
  /** A draft in the voice of the director. It decides nothing. */
  compose_director_message(game) {
    const { name, traits } = director(game);
    const context = { director: name, traits: traits.join(", ").toLowerCase() || "hopeful", year: START_YEAR };
    const draft = game.writer.compose({ kind: "director_draft", context });
    return { ok: true, message: draft, data: { draft, ...templateFields(draft) } };
  },
  summary: (game) => ({ ok: true, message: report(game), data: { score: score(game), score_breakdown: scoreParts(game) } }),
  // The game is complete without a language model, and this is how the help of the old core says so.
  help: (game) => ({ ok: true, message: helpText(contactsGoal(game)), data: { ai: "offline (LOS_OFFLINE=1)" } }),
};
/** Those that need the session and not only the game. */
const OF_THE_SESSION = ["undo", "demo_replay"];
export const ACTION_IDS: readonly string[] = [...Object.keys(ACTIONS), ...OF_THE_SESSION].sort();

const eventView = ({ kind, text: words, data, generation }: GameEvent): Record<string, unknown> => ({ kind, ...fields("text", words), data, generation });

// ---------------------------------------------------------------------------------- the session

export interface Surroundings {
  /** A whole number nobody can foresee, for a game begun without a seed. */
  readonly entropy: () => number;
  /** For the date on a save file. */
  readonly now: () => Date;
}
interface Snapshot {
  readonly program: Record<string, unknown>;
  readonly chance: RandomState;
}

const two = (number: number): string => String(number).padStart(2, "0");
/** In local time, without a zone, as the files have always had it. */
const stamp = (now: Date): string =>
  `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}T${two(now.getHours())}:${two(now.getMinutes())}:${two(now.getSeconds())}`;

export class Session {
  private game: Game | null = null;
  /** One for each action that can be taken back, the oldest first. Not in a save. */
  private past: Snapshot[] = [];

  constructor(
    private readonly data: GameData,
    private readonly stream: PyRandom,
    private readonly around: Surroundings,
  ) {}

  /** Begins a game and answers with its view. A scenario brings its own seed and is played in the crowded world. */
  newGame({ seed = null, scenario = null, world = null }: { seed?: number | null; scenario?: string | null; world?: string | null } = {}): string {
    const spec = scenario === null ? undefined : Object.hasOwn(this.data.scenarios, scenario) ? this.data.scenarios[scenario] : null;
    if (spec === null) throw new Refusal(`unknown scenario '${scenario}'; known: ${Object.keys(this.data.scenarios).join(", ")}`);
    if (seed !== null && !Number.isSafeInteger(seed)) throw new Refusal("the seed must be a whole number");
    const chosen = WORLD_NAMES.find((name) => name === (world ?? CROWDED));
    if (!chosen) throw new Refusal(`unknown world '${world}'; known: ${WORLD_NAMES.join(", ")}`);
    const from = seed ?? spec?.seed ?? null;
    this.game = newGame(this.data, this.stream, from, from ?? this.around.entropy(), spec ? CROWDED : chosen, spec);
    this.past = [];
    return this.state();
  }

  /** Opens a save file and answers with its view. One that cannot be read leaves everything as it was. */
  load(file: string): string {
    const chance = this.stream.getState();
    try {
      const game = readGame(this.data, this.stream, programOf(file), this.around.entropy);
      const view = toJson(viewOf(game));
      this.game = game;
      this.past = [];
      return view;
    } catch (error) {
      this.stream.setState(chance);
      if (error instanceof Refusal) throw error;
      throw new Refusal(text("message.save.damaged", "the save file is damaged"), { cause: error });
    }
  }

  save(): string {
    const game = this.current();
    const file = {
      format_version: FORMAT_VERSION,
      saved_at: stamp(this.around.now()),
      label: "",
      generation: game.state.generation,
      year: yearNow(game),
      director: director(game).name,
      game_over: game.state.game_over,
      program: writeGame(game),
    };
    return toJson(file, 2);
  }

  /** What the player may see now. */
  state(): string {
    return toJson(viewOf(this.current()));
  }

  private current(): Game {
    if (!this.game) throw new Refusal(NO_GAME);
    return this.game;
  }

  /** One action. It always answers: what went wrong is in the answer. */
  perform(action: string, params: unknown = "{}"): string {
    if (!this.game && action !== "demo_replay") {
      const helped = action === "help";
      const message = helped ? helpText(WORLDS[CROWDED].contacts_goal) : NO_GAME;
      // The start screen reads `data.ai` whether there is a game or not.
      return toJson({ ok: helped, message, events: [], state: null, needs: null, ...(helped ? { data: { ai: "" } } : {}), undo: this.undoView() });
    }
    const { ok, message, needs = null, data } = this.invoke(action, params);
    const { game } = this;
    const events = game?.events.map(eventView) ?? [];
    if (game) game.events = [];
    return toJson({
      ok,
      ...fields("message", message ?? game?.message ?? ""),
      events,
      state: game && viewOf(game),
      needs,
      undo: this.undoView(),
      ...(data ? { data } : {}),
    });
  }

  private undoView(): Record<string, unknown> {
    return { available: this.past.length > 0, depth: this.past.length };
  }

  private invoke(action: string, given: unknown): Answer {
    if (!ACTION_IDS.includes(action)) return refuse(`unknown action '${action}'. Known actions: ${ACTION_IDS.join(", ")}.`);
    try {
      const params = parse(given);
      if (action === "demo_replay") {
        if (this.game) this.game.message = "";
        return this.replayDemo(params);
      }
      const game = this.current();
      return this.closed(game, action) ?? this.act(game, action, params);
    } catch (error) {
      if (error instanceof ParamError) return refuse(error.message);
      return refuse(`internal error in action '${action}': ${String(error)}`);
    }
  }

  /** Why an action cannot be taken now, whatever its parameters; null when it can. */
  private closed(game: Game, action: string): Answer | null {
    if (!AFTER_THE_END.has(action)) {
      if (game.state.game_over) {
        const reason = english(game.state.game_over_reason) ? game.state.game_over_reason : text("gameover.unspecified", "The program ended.");
        return refuse(text("message.game_over", `the game is over: ${reason}`, { reason }));
      }
      if (demoEnded(game)) return refuse(text("message.demo_ended", "the demo has ended: the first three hundred years are played"));
    }
    return ALWAYS.has(action) || offers(game).some(({ id }) => id === action) ? null : refuse(text("message.not_available", "action not available now"));
  }

  private act(game: Game, action: string, params: Params): Answer {
    // A doctrine is added to what the research had to say.
    if (action !== "choose_doctrine") game.message = "";
    if (action === "undo") return this.undo(game);
    if (NOT_UNDONE.has(action)) {
      const answer = ACTIONS[action]!(game, params);
      if (answer.ok && action === "advance_generation") this.past = [];
      return answer;
    }
    // The oldest goes before it is known whether the action was taken, as in Python: with twenty
    // kept, one refused leaves nineteen.
    this.past = [...this.past, { program: writeGame(game), chance: this.stream.getState() }].slice(-UNDO_MAX);
    let taken = false;
    try {
      const answer = ACTIONS[action]!(game, params);
      taken = answer.ok;
      return answer;
    } finally {
      if (!taken) this.past.pop();
    }
  }

  /** One action back, chance included: done again, it ends the same. */
  private undo(game: Game): Answer {
    const before = this.past.pop();
    if (!before) return refuse(text("message.undo.nothing", "nothing to undo"));
    const last = game.log.at(-1);
    this.game = readGame(this.data, this.stream, before.program, this.around.entropy);
    this.stream.setState(before.chance);
    if (!last) return { ok: true, message: text("message.undo.done_unnamed", "Undone: the last action.") };
    const what = restore(String(last.summary), { key: last.summary_key, params: last.summary_params } as Partial<Ref>);
    return { ok: true, message: text("message.undo.done", `Undone: ${what}.`, { what }) };
  }

  /** The demo played along its guided line to the start of a generation, in place of the game there was. */
  private replayDemo(params: Params): Answer {
    const generation = needWhole(params, "generation");
    const spec = this.data.scenarios[DEMO]!;
    const line = referenceLine(spec, generation);
    if (!line) throw new ParamError(`generation must be between 1 and ${spec.last_generation + 1}`);
    const before = { game: this.game, past: this.past };
    this.newGame({ scenario: DEMO });
    for (const { action, params: given = {} } of line) {
      const answer = this.invoke(action, given);
      if (answer.ok) continue;
      const said = answer.message ?? this.game!.message;
      this.game = before.game;
      this.past = before.past;
      throw new ParamError(`the reference line of play no longer replays: ${action} was refused (${said})`);
    }
    const game = this.current();
    game.events = [];
    this.past = [];
    const year = yearNow(game);
    return { ok: true, message: text("message.demo_replayed", `Demo replayed to the start of Generation ${generation} (Year ${year}).`, { generation, year }) };
  }
}

/** The game inside a save file. */
function programOf(file: string): unknown {
  let found: unknown = null;
  try {
    found = JSON.parse(file);
  } catch {
    // said below: whatever it is, it is no save
  }
  if (!isObject(found) || found.program === undefined) throw new Refusal(text("message.save.not_a_save", "this is not a Legacy of Stars save file"));
  if (found.format_version !== FORMAT_VERSION) throw new Refusal(text("message.save.other_version", "the save file is of a version this game cannot read"));
  return found.program;
}
