/** A generation ends and the next begins: what time alone brings, in the order it comes. */
import { briefing } from "./advisor";
import { askQuestion } from "./crises";
import { effectiveSkill, newDirector } from "./director";
import { deliverProbeReports } from "./discoveries";
import { EVIDENCE_GOAL, contacted, contactsGoal, demoEnded, director, emit, endGame, percent100, researched, techLevel, totalEvidence, unlockAchievement, yearNow, type Evidence, type Game } from "./game";
import { growColonies } from "./genesis";
import { GRACE_GENERATIONS, nextSelfDestructRisk, riskFactor, supportPenalty } from "./integration";
import { judgeGeneration } from "./interest";
import { beOverheard, deliverInformationAttacks, deliverPeaceAnswers, resolveAttacks } from "./launches";
import { deliverReplies } from "./messages";
import { fixed } from "./python";
import { researchIncome } from "./research";
import { discoverStars, observeSky } from "./sky";
import { keyed, text } from "./textkeys";
import { answerWow } from "./wow";

const ECOLOGICAL_RISK_MAX = 0.3;
/** Generations without an action after which the analyst speaks up, and then every so many. */
const IDLE_GENERATIONS = 2;

/** What this generation's director, support and funding allow. */
export function grantActionPoints(game: Game): void {
  const { state } = game;
  const earned = [state.public_support > 70, state.funding > 70, effectiveSkill(director(game), "administration") > 0.7].filter(Boolean).length;
  state.max_action_points = state.action_points = Math.max(1, 2 + earned + state.ap_modifier);
}

export function advanceGeneration(game: Game): void {
  if (demoEnded(game)) return;
  const { state } = game;
  state.idle_generations = state.actions_this_generation === 0 ? state.idle_generations + 1 : 0;
  state.actions_this_generation = 0;
  game.log = [];
  state.generation += 1;
  const { generation } = state;
  const year = yearNow(game);
  emit(game, "generation_start", text("event.generation_start", `── Generation ${generation} begins (Year ${year}) ──`, { generation, year }), { year });

  wearOn(game);
  if (!survive(game)) return;
  const arrivals = [deliverReplies, deliverPeaceAnswers, deliverProbeReports, deliverInformationAttacks, beOverheard, answerWow, resolveAttacks];
  for (const arrive of arrivals) {
    arrive(game);
    if (state.game_over) return;
  }
  handOver(game);

  if (state.idle_generations >= IDLE_GENERATIONS && state.idle_generations % IDLE_GENERATIONS === 0) {
    const { idle_generations } = state;
    const brief = briefing(game);
    const words = `Mission analyst's briefing (the program has been idle for ${idle_generations} generations):${brief}`;
    emit(game, "briefing", text("event.briefing", words, { idle_generations, briefing: brief }), { idle_generations });
  }
  growColonies(game);
  noticeContacts(game);
  if (state.funding < 20 || state.public_support < 10) {
    endGame(
      game,
      text("gameover.defunded", "The contact program was defunded: public support collapsed."),
      text("event.game_over.defunded", "GAME OVER: The contact program has been defunded due to lack of results or public support."),
    );
    return;
  }
  askQuestion(game);
  noticeAnswer(game);
}

/** What the years do to the public and to us. */
function wearOn(game: Game): void {
  const { state, stream } = game;
  const { traits } = director(game);
  // The public judges the generation that ended, before the new light adds to the next one.
  let decay = 0.5 + judgeGeneration(game);
  observeSky(game);
  if (researched(game, "global_education")) decay -= 0.2;
  if (traits.includes("Patient")) decay -= 0.5;
  state.public_support -= Math.max(0, decay);

  const penalty = supportPenalty(game.integration, state.generation);
  if (penalty < 0) {
    state.public_support += penalty;
    const words = `🧬 Integration crisis: public support ${fixed(penalty, 0, true)}% (our biology and our technology are pulling apart).`;
    emit(game, "crisis", text("event.crisis.integration", words, { support: penalty }));
  }

  state.self_destruct_risk = nextSelfDestructRisk(game.integration, state.self_destruct_risk, state.generation);
  if (researched(game, "atmospheric_scrubbing")) state.ecological_risk = Math.max(0, state.ecological_risk - 0.001);
  state.ecological_risk = Math.min(ECOLOGICAL_RISK_MAX, state.ecological_risk + (researched(game, "planetary_remediation") ? 0.0015 : 0.004));

  if (traits.includes("Traditional") && state.public_support < 50) state.public_support += 1;
  if (traits.includes("Intuitive") && stream.chance(0.05)) {
    state.research_points += 50;
    emit(game, "bonus", text("event.bonus.intuition", "💡 The director's intuition pays off: +50 RP.", { rp: 50 }));
  }
}

/** Whether we have not destroyed ourselves. */
function survive(game: Game): boolean {
  const { state, stream } = game;
  const grown = state.generation > GRACE_GENERATIONS;
  if (stream.chance(grown ? state.self_destruct_risk * riskFactor(game.integration, state.generation) : 0)) {
    const words =
      "💀 GAME OVER: SELF-DESTRUCTION 💀\n\n" +
      "The instincts that built the program outran the wisdom needed to survive it.\n" +
      "Somewhere, a listener notes that another young voice has gone quiet.";
    endGame(game, text("gameover.self_destruction", "Humanity destroyed itself; the contact program died with its civilization."), text("event.game_over.self_destruction", words));
    return false;
  }
  if (grown && stream.chance(state.ecological_risk)) {
    state.public_support -= 15;
    emit(game, "crisis", text("event.crisis.ecological", "🌍 EVENT: Ecological collapse. Public support -15%.", { support: -15 }));
  }
  return true;
}

/** The books are closed, and a new director takes over. */
function handOver(game: Game): void {
  const { state } = game;
  state.research_points += researchIncome(game);
  state.funding += (state.public_support - 50) / 10;
  state.funding += 5 * effectiveSkill(director(game), "administration");
  state.funding = Math.max(20, Math.min(100, state.funding));
  state.public_support = percent100(state.public_support);
  discoverStars(game);
  state.message_quality = 1 + techLevel(game) * 0.1 + state.knowledge_base / 100;
  game.directors.push(newDirector(game.stream, state.generation, director(game)));
  grantActionPoints(game);
  state.advisor_consulted_this_gen = false;
}

// ---------------------------------------------------------------------------------- victories; the game goes on

const LINE = "=".repeat(60);

function noticeContacts(game: Game): void {
  const contacts = contacted(game).map((star) => star.name);
  const count = contacts.length;
  if (count < contactsGoal(game) || game.state.victory) return;
  game.state.victory = true;
  if (contactsGoal(game) === 1) {
    const alone = `🎉 FIRST CONTACT: ${contacts.join(", ")} has answered. In a world this empty one voice is enough: humanity is not alone.\nThe program continues.`;
    emit(game, "victory", text("event.victory.contact_one", alone, { systems: contacts }), { contacts });
    unlockAchievement(game, "First Contact Network");
    return;
  }
  const words = `
${LINE}
       🎉 ACHIEVEMENT UNLOCKED: FIRST CONTACT NETWORK 🎉
${LINE}

You have established contact with ${count} distinct civilizations: ${contacts.join(", ")}.
Humanity is no longer alone in the dark.

The program continues. Foster these relationships, warn them of dangers,
or seek the answer to the ultimate question.
${LINE}
`;
  emit(game, "victory", text("event.victory.contact", words, { count, systems: contacts }), { contacts });
  unlockAchievement(game, "First Contact Network");
}

/** What the silence comes from, by the kind of evidence there is most of. */
const ANSWERS: Record<Evidence, string> = {
  extinction_evidence: "Most civilizations go extinct before reaching interstellar capability.",
  dark_forest_evidence: "The galaxy is a dark forest where speaking means death.",
  cooperation_evidence: "Peaceful civilizations exist but are extremely rare and cautious.",
  great_filter_evidence: "The biological-technological integration crisis destroys most species.",
};

function noticeAnswer(game: Game): void {
  const { state, evidence } = game;
  const total = totalEvidence(game);
  if (state.philosophical_victory || total < EVIDENCE_GOAL) return;
  state.philosophical_victory = true;
  const kinds = Object.keys(evidence) as Evidence[];
  const most = Math.max(...Object.values(evidence));
  const primary = kinds.find((kind) => evidence[kind] === most)!;
  const answer = text(`fermi.answer.${primary}`, ANSWERS[primary]);
  const { extinction_evidence: extinction, dark_forest_evidence: hostile, cooperation_evidence: peaceful, great_filter_evidence: great_filter } = evidence;
  const words = `🌟 PHILOSOPHICAL VICTORY 🌟

After ${state.generation} generations, humanity has gathered sufficient evidence
to answer the Fermi Paradox:

${answer}

Evidence collected:
- Extinction cases: ${extinction}
- Hostile encounters: ${hostile}
- Peaceful contacts: ${peaceful}
- Great Filter evidence: ${great_filter}

Total Evidence: ${total}/${EVIDENCE_GOAL}

You have answered one of humanity's greatest questions.
(The game continues...)
`;
  const params = { generations: state.generation, answer, extinction, hostile, peaceful, great_filter, total };
  emit(game, "victory", text("event.victory.fermi", words, params), keyed("explanation", answer));
  unlockAchievement(game, "Answer to Fermi");
}
