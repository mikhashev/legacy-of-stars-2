/**
 * Everything the player may see, as plain data: the one source of the interface
 * (docs/reference/web_contract.md). What is hidden never gets here.
 */
import { demoView } from "./demo";
import { SKILLS, effectiveSkill } from "./director";
import { discoveriesView } from "./discoveries";
import { EVIDENCE_GOAL, HIDDEN_STATS, ONE_AP, contacted, contactsGoal, demoEnded, director, techLevel, totalEvidence, yearNow, type Game } from "./game";
import { ARK_COST, arkTargets, genesisSummary, worldView } from "./genesis";
import { GRACE_GENERATIONS, inCrisis, integrationStatus, isIntegrated } from "./integration";
import { interestView, pledgeTerms, supportGain } from "./interest";
import { int, percent, round } from "./python";
import { availableTechnologies, researchIncome, researchPrice, techLock } from "./research";
import { scanTargets } from "./scans";
import { discoveryChance, reachLy, withinReach } from "./sky";
import { starView } from "./starView";
import { doctrineId } from "./techTree";
import { identifier, keyed, ref, text, type Text, type Words } from "./textkeys";
import { threatView } from "./threats";
import { START_YEAR, leakageFront } from "./time";
import { replyDates } from "./wow";

interface Offer {
  readonly id: string;
  readonly label: string;
  readonly cost: Words;
  /** What has to be given with it. */
  readonly needs: readonly string[];
}

/** What the player may do now. */
export function offers(game: Game): Offer[] {
  if (demoEnded(game)) return [];
  const offer = (id: string, label: string, cost: Words = "", ...needs: string[]): Offer => ({ id, label, cost, needs });
  const found = [
    offer("send_message", "Send Message to Star System", ONE_AP, "system", "text"),
    offer("focus_research", "Focus Research on Star System", ONE_AP, "system"),
    offer("public_outreach", "Conduct Public Outreach Campaign", ONE_AP),
    offer("research_tech", "Research Technology", text("cost.free_of_charge", "Free"), "tech"),
    offer("advance_generation", "Advance to Next Generation"),
  ];
  if (game.threats.length > 0) found.push(offer("defend", "Defensive Actions (Respond to Threats)", "", "threat", "defense"));
  if (game.flags.ai_advisor_unlocked) found.push(offer("consult_advisor", "Consult AI Strategic Advisor", text("cost.free_once", "Free, once/gen")));
  const candidates = scanTargets(game).length;
  if (candidates > 0) found.push(offer("listen_swan_song", `Listen for Swan Song (${candidates} candidate system${candidates === 1 ? "" : "s"})`, ONE_AP, "system"));
  if (game.genesis.unlocked) found.push(offer("genesis_seed", "Genesis Ark Program (Launch Ark)", ARK_COST, "system"));
  if (game.pending_crisis) found.push(offer("respond_event", `Respond to Philosophical Event: ${game.pending_crisis.name}`, "", "choice"));
  return found;
}

/** Every lasting change in force, a line each. */
function effects(game: Game): Text[] {
  const { flags, state, wow } = game;
  const lines: Text[] = [];
  const add = (holds: boolean, key: string, words: string): void => void (holds && lines.push(text(`effect.${key}`, words)));
  /** `share` from 0 to 1. */
  const addShare = (holds: boolean, key: string, share: number, words: (shown: string) => string): void => {
    const shown = percent(share, 0);
    if (holds) lines.push(text(`effect.${key}`, words(shown), { percent: Number(shown.slice(0, -1)) }));
  };
  const { attack_damage_reduction: mindset } = wow;
  addShare(mindset > 0, "defensive_mindset", mindset, (shown) => `Defensive mindset: -${shown} attack damage`);
  addShare(flags.passive_defense_bonus < 1, "orbital_defense", 1 - flags.passive_defense_bonus, (shown) => `Orbital Defense Grid: -${shown} attack damage`);
  const generations = flags.warning_time_bonus;
  if (generations) lines.push(text("effect.early_warning", `Early Warning Network: +${generations} generations of warning`, { generations }));
  add(flags.has_backup_colonies, "backup_colonies", "Distributed Backup Colonies: Earth is no longer humanity's only home");
  add(flags.ultimate_survival, "evacuation", "Emergency Evacuation Infrastructure: humanity survives any attack");

  const leaking = state.leakage_multiplier;
  add(leaking === 0, "total_silence", "Dark Forest Protocol: total silence");
  addShare(leaking !== 0 && leaking < 1, "leakage_reduced", 1 - leaking, (shown) => `Leakage reduced by ${shown}`);
  const lastChange = game.leakage_history.at(-1);
  if (lastChange) {
    const reach = yearNow(game) - lastChange[0];
    lines.push(text("effect.leakage_heard", `The latest change in our leakage is heard out to ${reach} light-years`, { reach }));
  }

  add(flags.has_laser_sails, "laser_sails", "Laser sails: +10% response chance");
  addShare(flags.von_neumann_defense_bonus < 1, "von_neumann", 1 - flags.von_neumann_defense_bonus, (shown) => `Von Neumann Defense: -${shown} probe attack damage`);
  add(flags.has_fusion_propulsion, "fusion", "Fusion Propulsion: heavy payloads can be delivered");
  add(flags.can_contact_post_biological, "post_biological", "Post-Biological Transition: post-biological minds can be addressed");
  add(game.genesis.unlocked, "genesis", "Genesis Ark Program: sterile worlds can be seeded");
  add(flags.ai_advisor_unlocked, "advisor", "AI Strategic Advisor: a free briefing once per generation");

  const crisis = state.generation > GRACE_GENERATIONS && inCrisis(game.integration, state.generation);
  add(crisis, "crisis_support", "Integration crisis: -10% public support per generation");
  add(crisis, "crisis_risk", "Integration crisis: +20% self-destruct risk");
  add(crisis, "crisis_research", "Integration crisis: -15% research income");
  add(isIntegrated(game.integration), "integrated", "High integration: -30% self-destruct risk");

  for (const name of game.active_doctrines) {
    const id = doctrineId(game.technologies, name);
    const words = `Doctrine: ${name}`;
    lines.push(id === null ? text("effect.doctrine_unlisted", words, { name }) : text("effect.doctrine", words, { doctrine: id }));
  }
  return lines;
}

function statusView(game: Game): Record<string, unknown> {
  const { state, integration } = game;
  return {
    action_points: state.action_points,
    max_action_points: state.max_action_points,
    funding: round(state.funding, 1),
    public_support: round(state.public_support, 1),
    knowledge_base: round(state.knowledge_base, 1),
    research_points: int(state.research_points),
    passive_rp: round(researchIncome(game), 1),
    tech_level: techLevel(game),
    self_destruct_risk: round(state.self_destruct_risk, 4),
    ecological_risk: round(state.ecological_risk, 4),
    broadcast_radius: leakageFront(yearNow(game)),
    leakage_multiplier: state.leakage_multiplier,
    integration_level: integration.level,
    ...keyed("integration_status", integrationStatus(integration, state.generation)),
  };
}

function directorView(game: Game): Record<string, unknown> {
  const person = director(game);
  return {
    name: person.name,
    traits: [...person.traits],
    trait_ids: person.traits.map(identifier),
    skills: Object.fromEntries(SKILLS.map((skill) => [skill, round(effectiveSkill(person, skill), 2)])),
  };
}

function technologiesView(game: Game): Record<string, unknown> {
  return {
    researched: [...game.technologies.values()].filter((tech) => tech.researched).map((tech) => tech.id),
    available: availableTechnologies(game).map((tech) => ({
      id: tech.id,
      name: tech.name,
      tier: tech.tier,
      cost: tech.entry.cost,
      cost_now: researchPrice(game, tech),
      description: tech.entry.description,
      ...keyed("year_context", tech.year_context),
      ...keyed("locked", techLock(game, tech)),
    })),
  };
}

function catalogView(game: Game): Record<string, unknown> {
  const reach = reachLy(game);
  const known = game.stars.size;
  return {
    known,
    total: Math.max(game.data.catalog.length, known),
    undiscovered: game.undiscovered.length,
    discovery_chance: round(discoveryChance(game), 2),
    reach_ly: Number.isFinite(reach) ? round(reach, 1) : null,
    within_reach: withinReach(game),
  };
}

function crisisView({ pending_crisis: asked }: Game): Record<string, unknown> | null {
  const named = ({ name, description }: { name: Text; description: Text }): Record<string, unknown> => ({ ...keyed("name", name), ...keyed("description", description) });
  return asked && { id: asked.id, ...named(asked), choices: asked.choices.map(named) };
}

export function viewOf(game: Game): Record<string, unknown> {
  const { state, wow, genesis } = game;
  const { generation } = state;
  const year = yearNow(game);
  const active = effects(game);
  const shown = {
    generation,
    year,
    systems: [...game.stars.values()].map((star, at) => starView(star, at + 1, { generation, wowSettled: wow.outcome !== null })),
    threats: game.threats.map((threat, at) => threatView(threat, at + 1, generation)),
    genesis: {
      unlocked: genesis.unlocked,
      ...keyed("summary", genesisSummary(genesis)),
      worlds: [...genesis.worlds.values()].map(worldView),
      targets: arkTargets(game),
    },
    wow: { decided: wow.decided, replied: wow.wow_replied, outcome: wow.outcome, ...replyDates(wow) },
  };
  return {
    ...shown,
    start_year: START_YEAR,
    director: directorView(game),
    status: statusView(game),
    active_doctrines: [...game.active_doctrines],
    active_doctrine_ids: game.active_doctrines.map((name) => doctrineId(game.technologies, name) ?? name),
    active_effects: active,
    effect_keys: active.map(ref),
    catalog: catalogView(game),
    technologies: technologiesView(game),
    fermi_evidence: { ...game.evidence, total: totalEvidence(game), goal: EVIDENCE_GOAL },
    contacts: contacted(game).length,
    contacts_goal: contactsGoal(game),
    world: game.world,
    victory: state.victory,
    philosophical_victory: state.philosophical_victory,
    swan_song_targets: scanTargets(game),
    public_interest: interestView(game),
    discoveries: discoveriesView(game),
    pending_event: crisisView(game),
    achievements: [...game.achievements],
    achievement_ids: game.achievements.map(identifier),
    stats: Object.fromEntries(Object.entries(game.stats).filter(([name]) => !HIDDEN_STATS.has(name))),
    generation_log: game.log.map((row) => ({ ...row })),
    actions: offers(game).map(({ id, label, cost, needs }) => ({
      id,
      label,
      ...keyed("cost", cost),
      needs,
      ...(id === "public_outreach" ? { support_gain: supportGain(game), pledge: pledgeTerms(game) } : {}),
    })),
    game_over: state.game_over,
    ...keyed("game_over_reason", state.game_over_reason),
    demo: demoView(game, shown as unknown as Parameters<typeof demoView>[1]),
  };
}
