/** The analyst: a briefing made of what the player can see, by rules alone. */
import { EVIDENCE_GOAL, contacted, contactsGoal, logAction, totalEvidence, yearNow, type Game } from "./game";
import { GRACE_GENERATIONS, inCrisis } from "./integration";
import { fixed, int, percent, round } from "./python";
import { availableTechnologies } from "./research";
import { scanTargets } from "./scans";
import { pendingStars, reachLy, withinReach } from "./sky";
import type { Star } from "./star";
import { WATCHED_FROM } from "./starView";
import { join, text, type Text, type Words } from "./textkeys";
import { defensePercent, generationsLeft, typeLabel } from "./threats";
import { leakageFront, yearOfGeneration } from "./time";

/** Free, once a generation, when the technology is there. */
export function consultAdvisor(game: Game): void {
  const { state } = game;
  if (!game.flags.ai_advisor_unlocked) {
    game.message = text("message.advisor.locked", "AI Strategic Advisor not yet unlocked. Research 'AI Strategic Advisor' technology first.");
    return;
  }
  if (state.advisor_consulted_this_gen) {
    game.message = text("message.advisor.consulted", "AI Advisor already consulted this generation. Advice refreshes each generation.");
    return;
  }
  state.advisor_consulted_this_gen = true;
  logAction(game, "consult_advisor", text("log.consult_advisor", "Consulted the AI strategic advisor"), text("cost.free", "free"));
  game.message = briefing(game);
}

const LINE = "=".repeat(60);

export function briefing(game: Game): Text {
  const { generation } = game.state;
  const contacts = contacted(game).length;
  const evidence = totalEvidence(game);
  const contacts_goal = contactsGoal(game);
  const goals = { contacts, contacts_goal, evidence, evidence_goal: EVIDENCE_GOAL };
  return join([
    `\n${LINE}`,
    text("brief.title", `🤖 AI STRATEGIC BRIEFING - Generation ${generation}`, { generation }),
    LINE,
    "",
    ...threats(game),
    "",
    ...resources(game),
    "",
    ...systems(game),
    "",
    integration(game),
    "",
    text("brief.actions.heading", "RECOMMENDED ACTIONS:"),
    ...advice(game).map((line, at) => text("brief.numbered", `  ${at + 1}. ${line}`, { n: at + 1, text: line })),
    "",
    text("brief.progress", `VICTORY PROGRESS: ${contacts}/${contacts_goal} contacts | Fermi evidence ${evidence}/${EVIDENCE_GOAL}`, goals),
    LINE,
    text("brief.complete", "AI Advisor analysis complete."),
    LINE,
  ]);
}

function threats(game: Game): Text[] {
  const heading = text("brief.threats.heading", "THREAT ASSESSMENT:");
  if (game.threats.length === 0) {
    const front = fixed(leakageFront(yearNow(game)), 0);
    return [heading, text("brief.threats.none", `  ✓ No hostile fleets detected. Our leakage front has already passed ${front} LY.`, { front: Number(front) })];
  }
  const fleets = game.threats.map((threat) => {
    const eta = generationsLeft(threat, game.state.generation);
    const defended = defensePercent(threat);
    const urgency = eta <= 1 ? "IMMINENT" : eta <= 3 ? "HIGH" : "TRACKED";
    const system = threat.source.name;
    const words = `  ⚠️ ${urgency}: ${typeLabel(threat.attack_type)} from ${system} - ETA ${eta} gen(s), ${defended}% defended`;
    return text("brief.threats.fleet", words, { urgency, attack_type: threat.attack_type, system, eta, defended });
  });
  const open = game.threats.some((threat) => defensePercent(threat) === 0);
  return [heading, ...fleets, ...(open ? [text("brief.threats.deploy", "  → Deploy Evacuation or the Emergency Defense Protocol before arrival.")] : [])];
}

function resources(game: Game): Text[] {
  const { public_support: support, funding, research_points } = game.state;
  const lines = [
    text("brief.resources.heading", "RESOURCE STATUS:"),
    support < 30
      ? text("brief.resources.support_critical", "  ❌ CRITICAL: Public support dangerously low. Conduct outreach NOW.")
      : support < 50
        ? text("brief.resources.support_declining", "  ⚠️ Public support declining. Schedule an outreach campaign.")
        : text("brief.resources.support_adequate", "  ✓ Public support adequate."),
    funding < 30
      ? text("brief.resources.funding_critical", "  ❌ CRITICAL: Funding crisis. Support drives funding; restore it first.")
      : funding < 50
        ? text("brief.resources.funding_low", "  ⚠️ Funding below optimal.")
        : text("brief.resources.funding_stable", "  ✓ Funding stable."),
  ];
  const affordable = availableTechnologies(game)
    .filter((tech) => research_points >= tech.entry.cost)
    .slice(0, 3);
  if (affordable.length > 0) {
    const names = affordable.map((tech) => tech.name).join(", ");
    lines.push(text("brief.resources.research", `  💡 Research available now: ${names}`, { techs: affordable.map((tech) => tech.id) }));
  }
  return lines;
}

const MAX_NOTES = 6;
const MAX_OVERDUE = 6;
const item = (words: Words): Text => text("brief.item", `  - ${words}`, { text: words });

function systems(game: Game): Text[] {
  const known = [...game.stars.values()].filter((star) => star.messages_sent.length > 0 || star.knowledge > 0).slice(0, MAX_NOTES);
  const lines = [text("brief.systems.heading", "SYSTEM NOTES:"), ...known.map((star) => item(assess(star)))];
  if (known.length === 0) lines.push(text("brief.systems.none_studied", "  - No systems studied yet. Focus Research reveals who is out there."));
  const beyond = pendingStars(game).length - withinReach(game);
  if (beyond > 0) {
    const reach = fixed(reachLy(game), 0);
    const words = `  - Detection reach ${reach} LY; ${beyond} catalogued stars lie beyond it - Detection technologies extend it.`;
    lines.push(text("brief.systems.reach", words, { reach: Number(reach), beyond }));
  }
  const overdue = overdueLetters(game);
  lines.push(...overdue.slice(0, MAX_OVERDUE).map(item));
  const count = overdue.length - MAX_OVERDUE;
  if (count > 0) lines.push(text("brief.systems.overdue_more", `  - ...and ${count} further message(s) whose answer is overdue.`, { count }));
  return lines;
}

/** A line for every letter whose answer should have been here. Why it is not, nobody on Earth can say. */
function overdueLetters(game: Game): Text[] {
  const year = yearNow(game);
  const lines = new Map<string, Text>();
  for (const star of game.stars.values())
    for (const letter of star.messages_sent) {
      if (letter.fate === "replied" || letter.fate === "nobody" || year < letter.expected_reply_year) continue;
      const read = yearOfGeneration(letter.generation) + round(star.distance);
      const words = `Our message to ${star.name} reached its target in ${read}; silence may mean they chose not to answer, or that they are no longer there.`;
      if (!lines.has(words)) lines.set(words, text("brief.overdue", words, { system: star.name, year: read }));
    }
  return [...lines.values()];
}

/** What may be said of a star from what is seen and what was sent. */
function assess(star: Star): Text {
  const system = star.name;
  const studied = star.knowledge >= WATCHED_FROM;
  if (studied && !star.has_civilization)
    return text("brief.system.nobody", `${system}: No civilization detected. Low risk; candidate for the Genesis Project.`, { system });
  if (studied && star.is_extinct) {
    const words = `${system}: Extinct civilization. No threat.`;
    return star.has_swan_song && star.knowledge >= 60
      ? text("brief.system.extinct_archives", `${words} Archives likely - listen for a swan song.`, { system })
      : text("brief.system.extinct", words, { system });
  }
  const received = star.received_messages.length;
  if (received > 0) {
    const words = `${system}: Responded to ${received} message(s). Contact established; verify intentions before sharing more.`;
    return text("brief.system.responded", words, { system, count: received });
  }
  const sent = star.messages_sent.length;
  if (sent > 0) {
    const words =
      `${system}: ⚠️ SUSPICIOUS - ${sent} message(s) sent, none answered. ` +
      "Silence may mean a listener-only civilization... or a hostile one. Avoid further contact.";
    return text("brief.system.unanswered", words, { system, count: sent });
  }
  if (studied) return text("brief.system.detected", `${system}: Civilization detected, not yet contacted. Study before speaking.`, { system });
  const knowledge = int(star.knowledge);
  return text("brief.system.unknown", `${system}: Unknown. Knowledge ${knowledge}%. Risk level unclear.`, { system, knowledge });
}

function integration(game: Game): Text {
  const shown = percent(game.integration.level, 0);
  const params = { percent: Number(shown.slice(0, -1)) };
  if (game.state.generation <= GRACE_GENERATIONS) {
    const words = `INTEGRATION: ${shown} - grace period until Generation ${GRACE_GENERATIONS}, then low integration will cost support and raise self-destruct risk.`;
    return text("brief.integration.grace", words, { ...params, generation: GRACE_GENERATIONS });
  }
  if (!inCrisis(game.integration, game.state.generation)) return text("brief.integration.transition", `INTEGRATION: ${shown} - transition under way.`, params);
  const words = `INTEGRATION: ${shown} - CRISIS. Research Transcendence technologies (Bio-Engineering → Synthetic Biology / Neural Interface).`;
  return text("brief.integration.crisis", words, params);
}

function advice(game: Game): Text[] {
  const lines: Text[] = [];
  if (game.threats.some((threat) => defensePercent(threat) < 50)) lines.push(text("brief.actions.defend", "Defend against incoming fleets (Defensive Actions)."));
  if (game.state.public_support < 50) lines.push(text("brief.actions.outreach", "Public Outreach to restore support."));
  if (scanTargets(game).length > 0)
    lines.push(text("brief.actions.swan_songs", `Study extinct systems to ${WATCHED_FROM}%+ knowledge, then listen for their swan songs.`, { percent: WATCHED_FROM }));
  const unknown = [...game.stars.values()].find((star) => star.knowledge < WATCHED_FROM);
  if (unknown) lines.push(text("brief.actions.study", `Focus Research on unstudied systems (${unknown.name} first).`, { system: unknown.name }));
  if (contacted(game).length < contactsGoal(game))
    lines.push(text("brief.actions.write_to_friends", "Message civilizations that already responded; each reply is safe evidence of cooperation."));
  return lines.length > 0 ? lines : [text("brief.actions.stable", "Position is stable. Invest research points in detection and defense technologies.")];
}
