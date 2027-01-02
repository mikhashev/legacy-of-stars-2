/** Questions the programme has to answer before a generation can end: the five crises, and those of the discoveries. */
import { CRISES, type Effects, type Question } from "./crisisTexts";
import { mayBeAsked, sendProbe } from "./discoveries";
import { NO_AP, addEvidence, atMost100, emit, logAction, percent100, researched, type Game, type GameData } from "./game";
import { integrate } from "./integration";
import { noteNews } from "./interest";
import { contactEquals } from "./messages";
import { Saved, SaveError, isObject } from "./saved";
import { english, join, text, type Text, type Words } from "./textkeys";
import { CROWDED } from "./worlds";

export interface Choice {
  readonly name: Text;
  readonly description: Text;
  readonly effects: Effects;
  readonly result: Text;
}

export interface Crisis {
  readonly id: string;
  readonly name: Text;
  readonly description: Text;
  readonly generations: readonly number[];
  readonly chance: number;
  readonly choices: readonly Choice[];
  has_triggered: boolean;
  chosen_option: Words | null;
}

/** When each may be asked, besides its generations. */
const CONDITIONS: Record<keyof typeof CRISES, (game: Game) => boolean> = {
  biology_tech_gap: (game) => game.integration.level < 0.4,
  expansion_instinct: () => true,
  ai_consciousness: (game) => researched(game, "neural_interface"),
  cosmic_purpose: (game) => game.state.knowledge_base > 60,
  mirror_civilization: (game) => game.world === CROWDED && [...game.stars.values()].filter((star) => star.knowledge > 50).length >= 2,
};
const mayHappen = (game: Game, id: string): boolean => (id in CONDITIONS ? CONDITIONS[id as keyof typeof CRISES](game) : mayBeAsked(game, id));

function crisis(id: string, { name, description, generations, chance, choices }: Question): Crisis {
  const of = (part: string, words: string): Text => text(`crisis.${id}.${part}`, words);
  return {
    id,
    name: of("name", name),
    description: of("description", description),
    generations,
    chance,
    choices: choices.map((choice, n) => ({
      name: of(`choice.${n}.name`, choice.name),
      description: of(`choice.${n}.description`, choice.description),
      effects: choice.effects,
      result: of(`choice.${n}.result`, choice.effects.message),
    })),
    has_triggered: false,
    chosen_option: null,
  };
}

/** Every question there is, none asked yet. */
export function allCrises({ discoveries }: GameData): Map<string, Crisis> {
  const asked = Object.entries(discoveries).flatMap(([id, { question }]): [string, Question][] => (question ? [[id, question]] : []));
  return new Map([...Object.entries<Question>(CRISES), ...asked].map(([id, question]) => [id, crisis(id, question)]));
}

/** At most one a generation, and none while another waits for its answer. */
export function askQuestion(game: Game): void {
  if (game.pending_crisis) return;
  const { generation } = game.state;
  for (const asked of game.crises.values()) {
    const [from, to] = asked.generations as [number, number];
    if (asked.has_triggered || generation < from || generation > to || !mayHappen(game, asked.id)) continue;
    if (!game.stream.chance(asked.chance)) continue;
    asked.has_triggered = true;
    game.pending_crisis = asked;
    const words = `🤔 PHILOSOPHICAL CRISIS: ${asked.name}. A decision is required before the next generation.`;
    emit(game, "philosophical_event", text("event.philosophical_event", words, { event: asked.name }), { event_id: asked.id });
    return;
  }
}

/** What an answer does; the sentence that says so. */
function apply(game: Game, asked: Crisis, { name, effects, result }: Choice): Text {
  const { state } = game;
  const { public_support, funding, research_points, knowledge_base, self_destruct_risk, integration, action_points, news = 0, probe, special } = effects;
  if (public_support !== undefined) state.public_support = percent100(state.public_support + public_support);
  if (funding !== undefined) state.funding = percent100(state.funding + funding);
  if (research_points !== undefined) state.research_points = Math.max(0, state.research_points + research_points);
  if (knowledge_base !== undefined) state.knowledge_base = atMost100(state.knowledge_base + knowledge_base);
  if (self_destruct_risk !== undefined) state.self_destruct_risk += self_destruct_risk;
  if (integration !== undefined) integrate(game.integration, integration, `${asked.name} - ${name}`);
  if (action_points !== undefined) {
    state.ap_modifier += action_points;
    state.max_action_points = Math.max(1, state.max_action_points + action_points);
    state.action_points = Math.max(0, Math.min(state.action_points, state.max_action_points));
  }
  for (let n = 0; n < news; n += 1) noteNews(game);
  if (probe) sendProbe(game, asked.id, probe.distance_ly);
  return special === "mirror_contact_attempt" ? join([result, contactEquals(game)], "\n\n") : result;
}

const LINE = "=".repeat(60);

/** Answers the question that waits. */
export function answerCrisis(game: Game, choice: number): void {
  const asked = game.pending_crisis!;
  const chosen = asked.choices[choice]!;
  asked.chosen_option = chosen.name;
  const result = apply(game, asked, chosen);
  game.stats.events_resolved += 1;
  addEvidence(game, "great_filter_evidence", 1);
  const words = `${LINE}
         🤔 PHILOSOPHICAL EVENT: ${asked.name}
${LINE}

CHOICE: ${chosen.name}

${result}

+1 Fermi evidence (Great Filter): humanity confronted this crisis.
${LINE}
`;
  const names = { event: asked.name, choice: chosen.name };
  game.message = text("message.event_answered", words, { ...names, result });
  logAction(game, "respond_event", text("log.respond_event", `Answered ${asked.name}: ${chosen.name}`, names), NO_AP);
  game.pending_crisis = null;
}

// ---------------------------------------------------------------------------------- the save

export const writeCrises = (crises: ReadonlyMap<string, Crisis>): Record<string, unknown> => ({
  events: Object.fromEntries([...crises.values()].map(({ id, has_triggered, chosen_option }) => [id, { has_triggered, chosen_option: chosen_option && english(chosen_option) }])),
});

/** One this version does not know is passed over. */
export function readCrises(crises: ReadonlyMap<string, Crisis>, data: unknown, where = "philosophical_events"): void {
  const events = new Saved(data, where).raw("events");
  if (events === undefined) return;
  if (!isObject(events)) throw new SaveError(`${where}.events`, events);
  for (const [id, item] of Object.entries(events)) {
    const found = crises.get(id);
    if (!found) continue;
    const saved = new Saved(item, `${where}.events.${id}`);
    found.has_triggered = saved.flag("has_triggered");
    found.chosen_option = saved.orNull("chosen_option", saved.text);
  }
}
