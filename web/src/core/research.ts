/** Research: what a technology costs now, what stands in its way, and what it changes for good. */
import { effectiveSkill } from "./director";
import { NO_AP, addEvidence, allResearched, director, logAction, noteAction, percent100, researched, yearNow, type Game } from "./game";
import { integrate, integrationLines, researchEfficiency, tier5Lock } from "./integration";
import { fixed, int, sum } from "./python";
import { changeLeakage } from "./leakage";
import { takeDiscount } from "./swanSongs";
import { wholePercent, type Tech } from "./techTree";
import { join, text, type Text, type Words } from "./textkeys";
import { yearOfGeneration } from "./time";

/** Of a listed cost, by how good the director is at science: 0.7 to 1.1. */
const costFactor = (game: Game): number => 1.1 - 0.4 * effectiveSkill(director(game), "science");

/** What it would take now, every discount in. */
export function researchPrice(game: Game, tech: Tech): number {
  const price = int(tech.entry.cost * costFactor(game));
  const discount = game.swan_songs.next_tech_discount;
  return discount > 0 ? int(price * (1 - discount)) : price;
}

/** Why one that is otherwise open cannot be had now, or null. */
export const techLock = (game: Game, tech: Tech): Text | null => (tech.tier >= 5 ? tier5Lock(game.integration) : null);

const met = (game: Game, tech: Tech): boolean => tech.entry.prerequisites.every((id) => researched(game, id));

export const availableTechnologies = (game: Game): Tech[] =>
  [...game.technologies.values()]
    .filter((tech) => !tech.researched && game.state.generation >= tech.min_generation && met(game, tech))
    .sort((a, b) => a.tier - b.tier || a.entry.cost - b.entry.cost);

/** Points of a generation before what low integration takes. */
const income = (game: Game): number => 20 + game.state.funding / 5 + sum(allResearched(game).map((tech) => tech.entry.passive_rp ?? 0));
export const researchIncome = (game: Game): number => income(game) * researchEfficiency(game.integration, game.state.generation);

/** Why it is refused, or null. */
function refusal(game: Game, tech: Tech, price: number, full: number, factor: number): Words | null {
  const { state, technologies } = game;
  const generation = tech.min_generation;
  if (state.generation < generation) {
    const year = yearOfGeneration(generation);
    return text("message.research.not_yet", `Technology not yet available. Unlocks in Generation ${generation} (Year ${year}).`, { generation, year });
  }
  const reason = techLock(game, tech);
  if (reason) return text("message.research.locked", `${tech.name} is locked: ${reason}.`, { tech: tech.id, reason });

  const base = tech.entry.cost;
  if (state.research_points < full && price === full) {
    const efficiency = wholePercent(1 - factor);
    const words = `Not enough Research Points! Need ${full} (Base: ${base}, Director Efficiency: ${efficiency}%)`;
    return text("message.research.too_dear", words, { need: full, base, efficiency });
  }
  const missing = tech.entry.prerequisites.find((id) => !researched(game, id));
  if (missing !== undefined) return text("message.research.prerequisite", `Prerequisite not met: ${technologies.get(missing)?.name ?? missing}`, { tech: missing });
  if (state.research_points < price) {
    const discount = wholePercent(game.swan_songs.next_tech_discount);
    const words = `Not enough Research Points! Need ${price} (Base: ${base}, Dir: ${full}, Discount: ${discount}%)`;
    return text("message.research.too_dear_discounted", words, { need: price, base, director_cost: full, discount });
  }
  return null;
}

/** Researches it, or says why not. True when a doctrine has to be chosen now. */
export function research(game: Game, tech: Tech): boolean {
  const factor = costFactor(game);
  const full = int(tech.entry.cost * factor);
  const price = researchPrice(game, tech);
  const refused = refusal(game, tech, price, full, factor);
  if (refused) {
    game.message = refused;
    return false;
  }
  const discount = takeDiscount(game.swan_songs);
  game.state.research_points -= price;
  tech.researched = true;
  noteAction(game, "research_tech", text("log.research_tech", `Researched ${tech.name}`, { tech: tech.id }), text("cost.rp", `${price} RP`, { n: price }));
  game.stats.techs_researched += 1;

  const saved = tech.entry.cost - full;
  const done =
    discount > 0
      ? text("message.research.done_discounted", `Researched ${tech.name}! (Discounted by ${wholePercent(discount)}%)`, { tech: tech.id, discount: wholePercent(discount) })
      : text("message.research.done", `Researched ${tech.name}!`, { tech: tech.id });
  const lines = [done, text("message.research.saved", `Director Efficiency Saved ${saved} RP.`, { rp: saved })];
  const { special } = tech.entry;
  if (special) lines.push(...(EFFECTS[special]?.(game, tech) ?? []), ...integrationLines(game.integration, game.state.generation));
  game.message = join(lines);
  return tech.doctrines.length > 0;
}

/** Growing together with our machines is an answer to the Great Filter. */
function transition(amount: number, icon: string, game: Game, tech: Tech): Text[] {
  integrate(game.integration, amount, tech.name);
  addEvidence(game, "great_filter_evidence", 2);
  const percent = Math.round(amount * 100);
  return [text(`message.effect.integration_${percent}`, `${icon} ${tech.name}: +${percent}% integration progress (+2 Fermi evidence)`, { tech: tech.id })];
}

/** From this year on our technology lets out only this much. */
function quieten(game: Game, leaking: number): void {
  changeLeakage(game.leakage_history, yearNow(game), game.state.leakage_multiplier, leaking);
  game.state.leakage_multiplier = leaking;
}

/** What each `special` of the tree does, and the lines it adds to the message. */
const EFFECTS: Record<string, (game: Game, tech: Tech) => Text[]> = {
  passive_defense_40: ({ flags }) => {
    flags.passive_defense_bonus = 0.6;
    return [text("message.effect.passive_defense", "🛡️ Passive Defense Online: All future attacks reduced by 40%")];
  },
  warning_time_bonus_2: ({ flags }) => {
    flags.warning_time_bonus = 2;
    return [text("message.effect.early_warning", "⚠️ Early Warning Active: +2 generations to prepare for attacks")];
  },
  prevents_annihilation: ({ flags }) => {
    flags.has_backup_colonies = true;
    return [text("message.effect.backup_colonies", "🌍 Backup Colonies Online: Humanity no longer depends on Earth alone")];
  },
  unlocks_ai_advisor: ({ flags }) => {
    flags.ai_advisor_unlocked = true;
    return [text("message.effect.advisor", "🤖 AI Strategic Advisor unlocked!")];
  },
  unlock_post_bio_contact: ({ flags }) => {
    flags.can_contact_post_biological = true;
    return [text("message.effect.post_biological", "✨ Post-Biological Contact enabled!")];
  },
  ultimate_survival: ({ flags }) => {
    flags.ultimate_survival = true;
    return [text("message.effect.evacuation", "🚀 Emergency Evacuation: Humanity WILL survive any attack")];
  },
  reduces_ecological_risk: ({ state }) => {
    state.ecological_risk = Math.max(0, state.ecological_risk - 0.1);
    return [text("message.effect.remediation", "🌱 Planetary Remediation: Ecological Risk reduced by 10%")];
  },
  passive_eco_scrubbing: () => [text("message.effect.scrubbing", "🍃 Atmospheric Scrubbing: Passive ecological repair initiated")],
  unlocks_nano_ecology: () => [text("message.effect.nano_swarm", "🌫️ Nano-Ecological Swarm: Active ecological purge capability unlocked")],

  reduces_leakage_30: (game) => {
    quieten(game, game.state.leakage_multiplier * 0.7);
    return [text("message.effect.leakage_30", "📡 Directional Transmission: Broadcast leakage reduced by 30%")];
  },
  reduces_leakage_50: (game) => {
    quieten(game, game.state.leakage_multiplier * 0.5);
    return [text("message.effect.leakage_50", "🔇 Radio Silence Protocol: Broadcast leakage reduced by 50%")];
  },
  reduces_leakage_80: (game) => {
    quieten(game, game.state.leakage_multiplier * 0.2);
    game.flags.cloaking_active = true;
    return [text("message.effect.leakage_80", "👻 Civilization Cloaking: Broadcast leakage reduced by 80%")];
  },
  dark_forest_protocol: (game) => {
    const { state } = game;
    quieten(game, 0);
    state.public_support = Math.max(0, state.public_support - 50);
    return [text("message.effect.total_silence", "🌑 Dark Forest Protocol: Complete electromagnetic silence (-50% public support)")];
  },

  unlocks_solar_sails: ({ flags }) => {
    flags.has_solar_sails = true;
    return [text("message.effect.solar_sails", "☀️ Solar Sails: Foundation for advanced propulsion")];
  },
  unlocks_laser_sails: ({ flags }) => {
    flags.has_laser_sails = true;
    flags.message_delivery_speed = 0.175;
    return [text("message.effect.laser_sails", "🚀 Laser Sails: high-power directed transmissions, +10% response chance")];
  },
  unlocks_von_neumann_defense: ({ flags }) => {
    flags.von_neumann_defense_bonus = 0.7;
    return [text("message.effect.von_neumann", "🛡️ Von Neumann Defense: +30% defense against probe attacks")];
  },
  unlocks_fusion_propulsion: ({ flags }) => {
    flags.has_fusion_propulsion = flags.can_send_heavy_probes = true;
    return [text("message.effect.fusion", "⚛️ Fusion Propulsion: Heavy payload delivery capability")];
  },
  unlocks_genesis: ({ genesis }) => {
    genesis.unlocked = true;
    return [text("message.effect.genesis", "🌱 Genesis Project unlocked: sterile worlds can now be seeded with Earth life")];
  },

  integration_30: (game, tech) => transition(0.3, "🧬", game, tech),
  integration_40: (game, tech) => transition(0.4, "🧠", game, tech),
  /** How far it takes us is settled by the doctrine chosen next. */
  integration_variable: () => [],
  hybrid_civilization_complete: ({ state, integration }, tech) => {
    state.self_destruct_risk = 0.001;
    integrate(integration, 0.1, tech.name);
    return [text("message.effect.hybrid", "✨ HYBRID CIVILIZATION COMPLETE ✨"), text("message.effect.hybrid_risk", "Self-destruct risk minimized.")];
  },
};
/** The effects the core knows, for the test that the tree asks for no other. */
export const KNOWN_EFFECTS: readonly string[] = Object.keys(EFFECTS);

/** The way a researched technology is used, once it is known that there is such an option. */
export function chooseDoctrine(game: Game, tech: Tech, option: number): void {
  const { name, effects = {} } = tech.doctrines[option]!;
  const { state } = game;
  const signed = (value: number, digits: number): [string, { percent: number }] => [fixed(value, digits, true), { percent: Number(fixed(value, digits)) }];
  const details: Text[] = [];
  tech.chosen_doctrine = name;

  if (effects.integration !== undefined) {
    integrate(game.integration, effects.integration, `${tech.name}: ${name}`);
    addEvidence(game, "great_filter_evidence", 2);
    const percent = wholePercent(effects.integration);
    details.push(text("message.doctrine.integration", `+${percent}% integration, +2 Fermi evidence (Great Filter)`, { percent }));
  }
  if (effects.public_support !== undefined) {
    state.public_support = percent100(state.public_support + effects.public_support);
    const [shown, params] = signed(effects.public_support, 0);
    details.push(text("message.doctrine.support", `${shown}% public support`, params));
  }
  for (const risk of [effects.self_destruct_modifier, effects.self_destruct_risk]) {
    if (risk === undefined) continue;
    state.self_destruct_risk = Math.max(0, state.self_destruct_risk + risk);
    const [shown, params] = signed(risk * 100, 1);
    details.push(text("message.doctrine.risk", `${shown}% self-destruct risk`, params));
  }
  if (effects.funding !== undefined) {
    state.funding = percent100(state.funding + effects.funding);
    const [shown, params] = signed(effects.funding, 0);
    details.push(text("message.doctrine.funding", `${shown}% funding`, params));
  }

  game.active_doctrines.push(name);
  const doctrine = `${tech.id}.${option}`;
  const adopted = `Doctrine adopted: ${name}`;
  const summary =
    details.length > 0
      ? text("message.doctrine.adopted_with", `${adopted} (${details.join("; ")})`, { doctrine, details: join(details, "; ") })
      : text("message.doctrine.adopted", adopted, { doctrine });
  // Below what the research had to say: the two are one message.
  game.message = `${game.message}` ? join([game.message, summary], "\n\n") : summary;
  logAction(game, "choose_doctrine", text("log.choose_doctrine", `Adopted the doctrine ${name}`, { doctrine }), NO_AP);
}
