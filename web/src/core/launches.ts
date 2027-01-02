/**
 * From a launch far away to the blow: fleets nobody has seen yet, the warnings their light brings,
 * weapons made of words, offers of peace, and what is left after the landing.
 */
import { addEvidence, announceEvidence, atMost100, emit, endGame, techLevel, unlockAchievement, upper, yearNow, type Game } from "./game";
import { deliverColonyNews } from "./genesis";
import { noteNews } from "./interest";
import { leakageHeardFrom, listenToEarth } from "./leakage";
import { listSender, pendingStars, unlistedStar } from "./sky";
import type { Star } from "./star";
import { text, type Words } from "./textkeys";
import { blow, defenseIds, generationsLeft, typeLabel, type Threat } from "./threats";
import { centiLightYears, fleetGenerations, launchSeenYears, leakageFront, yearOfGeneration } from "./time";
import type { Stage } from "./timeline";

/** A fleet on its way that nobody on Earth knows of. A save holds it in these words. */
export interface Launch {
  readonly system: string;
  /** When the light of the launch is here. */
  readonly detect_gen: number;
  readonly arrival_gen: number;
  readonly source_stage: Stage | null;
  readonly attack_type: string;
  /** The sentence the warning adds: what set it off. */
  readonly note: string;
  readonly launch_year: number | null;
  /** What there is to tell besides the warning. */
  readonly news?: Words;
}

const CAUSES = {
  none: "",
  message: " It left when our message reached them.",
  trap: " Their friendly transmission masked a launch signature behind it.",
  leakage: " They found us through our own electromagnetic leakage.",
  genesis: " Our own creation has turned against us.",
} as const;
export type Cause = keyof typeof CAUSES;
export const noteOf = (cause: Cause): string => CAUSES[cause];

/** Probes of the nearest stars would land in the generation that sees them leave: the blow waits for the next. */
export function launch(game: Game, star: Star, sent: { arrival_gen: number; detect_gen: number; attack_type?: string; cause: Cause; stage: Stage | null; year: number; news?: Words }): void {
  star.has_detected_earth = true; // it does not launch twice
  game.launches.push({
    system: star.name,
    detect_gen: sent.detect_gen,
    arrival_gen: Math.max(sent.arrival_gen, sent.detect_gen + 1),
    source_stage: sent.stage,
    attack_type: sent.attack_type ?? "fleet",
    note: noteOf(sent.cause),
    launch_year: sent.year,
    ...(sent.news === undefined ? {} : { news: sent.news }),
  });
}

/** A fleet that leaves on reading what we send now: seen with the answer, here at a tenth of the speed of light. */
export function launchOnReading(game: Game, star: Star, answerGen: number, stage: Stage | null, cause: Cause, more: { attack_type?: string; news?: Words } = {}): void {
  const centi = centiLightYears(star.distance);
  const seen = yearNow(game) + launchSeenYears(2 * centi);
  launch(game, star, { arrival_gen: game.state.generation + fleetGenerations(centi), detect_gen: answerGen, cause, stage, year: seen - launchSeenYears(centi), ...more });
}

/** Launches whose light is here become warnings. */
export function revealLaunches(game: Game): void {
  for (const sent of [...game.launches]) {
    if (sent.detect_gen > game.state.generation) continue;
    game.launches.splice(game.launches.indexOf(sent), 1);
    listSender(game, sent.system);
    const star = game.stars.get(sent.system);
    if (!star) continue;
    // The same light brings both: why they come, then that they do.
    if (sent.attack_type === "genesis_fleet") deliverColonyNews(game, star.name);
    if (sent.news !== undefined)
      emit(game, "crisis", text("event.mirror.hostile", `🪞 NEWS FROM ${star.name}: ${sent.news}`, { system: star.name, news: sent.news }), { system: star.name });
    warn(game, star, sent);
  }
}

function warn(game: Game, source: Star, sent: Launch): void {
  const { generation } = game.state;
  const arrival_gen = sent.arrival_gen + (sent.arrival_gen > generation ? game.flags.warning_time_bonus : 0);
  const { attack_type } = sent;
  const threat: Threat = {
    source,
    arrival_gen,
    detected_gen: generation,
    attack_type,
    source_stage_name: sent.source_stage ?? source.civilization_stage,
    launch_year: sent.launch_year,
    defensive_actions_taken: [],
    defense_multiplier: 1,
    peace_offer: null,
  };
  game.threats.push(threat);
  source.has_detected_earth = true;
  game.stats.attacks_scheduled += 1;
  const system = source.name;
  announceEvidence(game, "dark_forest_evidence", 1, text("fermi.reason.hostile_launch", `hostile launch from ${system}`, { system }));
  const eta = generationsLeft(threat, generation);
  const year = yearOfGeneration(arrival_gen);
  const words =
    `⚠️ HOSTILE LAUNCH DETECTED: ${typeLabel(attack_type)} from ${system}.\n` +
    `ETA: Generation ${arrival_gen} (Year ${year}) - ${eta} generation(s) to prepare.${sent.note}\n` +
    "Use Defensive Actions to prepare.";
  // A sentence this version does not know goes out as words alone.
  const cause = (Object.keys(CAUSES) as Cause[]).find((id) => CAUSES[id] === sent.note);
  const warning = cause ? text("event.attack_warning", words, { attack_type, system, generation: arrival_gen, year, eta, cause }) : words;
  emit(game, "attack_warning", warning, { system, arrival_gen, eta, attack_type, ...(cause ? { cause } : {}) });
}

/** Whoever our radio has reached may notice us, and answers in their own way. */
export function beOverheard(game: Game): void {
  const { state, stream } = game;
  state.broadcast_radius = leakageFront(yearNow(game));
  // Radio does not ask whether a star is on our list.
  const unlisted = pendingStars(game).map((entry) => unlistedStar(game, entry));
  for (const star of [...game.stars.values(), ...unlisted]) {
    const leaking = leakageHeardFrom(star.distance, yearNow(game), game.leakage_history, state.leakage_multiplier);
    const heard = listenToEarth(star, state.generation, leaking, stream);
    if (!heard) continue;
    game.stats.passive_detections += 1;
    if (heard.answer === "information") game.info_attacks.push([star.name, heard.light_gen]);
    else launch(game, star, { arrival_gen: heard.arrival_gen, detect_gen: heard.light_gen, attack_type: heard.answer, cause: "leakage", stage: heard.stage, year: yearNow(game) });
  }
}

/** Weapons made of words arrive. Whatever has become of their senders since, a signal on its way cannot be called back. */
export function deliverInformationAttacks(game: Game): void {
  for (const sent of [...game.info_attacks]) {
    const [name, arrival] = sent;
    if (arrival > game.state.generation) continue;
    game.info_attacks.splice(game.info_attacks.indexOf(sent), 1);
    listSender(game, name);
    if (!game.stars.has(name)) continue;
    sufferInformationAttack(game, name);
    if (game.state.game_over) return;
  }
}

const INFORMATION_WEAPONS = ["corrupted_technology", "societal_manipulation", "false_hope_signal", "philosophical_weapon"] as const;

export function sufferInformationAttack(game: Game, system: string): void {
  const { state, stream } = game;
  const attack_type = stream.choice(INFORMATION_WEAPONS);
  game.stats.info_attacks += 1;
  let losses: Record<string, number>;
  let detail: string;
  if (attack_type === "corrupted_technology") {
    const rp_loss = stream.randint(100, 300);
    state.research_points = Math.max(0, state.research_points - rp_loss);
    losses = { rp_loss };
    detail = `Corrupted technical data spread through our research networks (-${rp_loss} RP).`;
  } else if (attack_type === "societal_manipulation") {
    const support_loss = stream.randint(15, 30);
    losses = { support_loss };
    detail = `Engineered memes fracture public opinion (-${support_loss}% support).`;
  } else if (attack_type === "false_hope_signal") {
    const funding_loss = stream.randint(10, 25);
    const support_loss = stream.randint(5, 15);
    state.funding -= funding_loss;
    losses = { funding_loss, support_loss };
    detail = `A false promise of salvation collapses when exposed (-${funding_loss}% funding, -${support_loss}% support).`;
  } else {
    state.self_destruct_risk += 0.01;
    const support_loss = stream.randint(10, 20);
    losses = { support_loss };
    detail = `A philosophical weapon seeds despair in our institutions (+1% self-destruct risk, -${support_loss}% support).`;
  }
  state.public_support -= losses.support_loss ?? 0;

  const words = `⚠️ INFORMATION ATTACK FROM ${system.toUpperCase()} ⚠️\n${detail}`;
  emit(game, "info_attack", text(`event.info_attack.${attack_type}`, words, { system, ...losses }), { system, attack_type, ...losses });
  announceEvidence(game, "dark_forest_evidence", 1, text("fermi.reason.information_warfare", `information warfare from ${system}`, { system }));
  if (state.public_support < 10 || state.funding < 20)
    endGame(
      game,
      text("gameover.information_warfare", `The program was terminated after information warfare from ${system}.`, { system }),
      text("event.game_over.information_warfare", "PROGRAM TERMINATED: information warfare destroyed public trust in the contact program."),
    );
}

/** Offers of peace whose effect would be seen by now: the fleet turns, or it comes on. */
export function deliverPeaceAnswers(game: Game): void {
  const { state } = game;
  for (const threat of [...game.threats]) {
    const offer = threat.peace_offer;
    if (!offer || offer.answer_gen > state.generation) continue;
    threat.peace_offer = null;
    const system = threat.source.name;
    if (!offer.accepted) {
      const words = `📡 NO ANSWER FROM ${system}: by now we would have seen their fleet turn back. It has not turned.`;
      emit(game, "crisis", text("event.peace.refused", words, { system }), { system });
      continue;
    }
    game.threats.splice(game.threats.indexOf(threat), 1);
    state.public_support = atMost100(state.public_support + 30);
    noteNews(game);
    const { director, skill } = offer;
    const words = `🕊️ DIPLOMATIC BREAKTHROUGH! 🕊️

The fleet from ${system} has turned back: the light of its turn has just reached us.
They read our offer of peace, sent by Director ${director} (diplomacy ${skill}%), and agreed.

Even a hostile civilization can sometimes be reasoned with.
Public support +30%.`;
    emit(game, "bonus", text("event.peace.accepted", words, { system, director, skill, support: 30 }), { system });
    announceEvidence(game, "cooperation_evidence", 1, text("fermi.reason.diplomacy", `diplomacy turned back ${system}`, { system }));
    unlockAchievement(game, "Diplomatic Breakthrough");
  }
}

/** Fleets that are due strike. */
export function resolveAttacks(game: Game): void {
  for (const threat of [...game.threats]) {
    if (generationsLeft(threat, game.state.generation) > 0) continue;
    game.threats.splice(game.threats.indexOf(threat), 1);
    strike(game, threat);
    if (game.state.game_over) return;
  }
}

const SAVED_BY = {
  none: null,
  defenses: "our defensive preparations",
  colonies: "the backup colonies beyond Earth",
  evacuation: "the emergency evacuation infrastructure",
};

function strike(game: Game, threat: Threat): void {
  const { state, flags, stats } = game;
  const { attack_type } = threat;
  const tech_level = techLevel(game);
  const hit = blow(threat, { ...flags, tech_level, wow_damage_reduction: game.wow.attack_damage_reduction });
  const { severity, support_loss, funding_loss, reduction, saved_by } = hit;
  const system = threat.source.name;
  const type = typeLabel(attack_type);
  stats.attacks_landed += 1;
  state.public_support -= support_loss;
  state.funding -= funding_loss;
  addEvidence(game, "dark_forest_evidence", 1);

  const actions = defenseIds(threat);
  const taken = threat.defensive_actions_taken;
  const defense = `${taken.length > 0 ? `\n\n🛡️ Defensive actions taken: ${taken.join(", ")}` : ""}\nTotal damage reduction: ${reduction}%`;
  if (hit.fatal) {
    const words = `💀 GAME OVER: EARTH ANNIHILATED 💀

${system}'s overwhelming technological superiority (${hit.stage} vs our tech level ${tech_level})
has proven catastrophic. The ${type} has destroyed all major population centers.
Humanity's first contact... was its last.${defense}

Dark Forest theory confirmed.`;
    endGame(
      game,
      text("gameover.annihilated", `Earth annihilated by the ${type} from ${system}.`, { attack_type, system }),
      text("event.game_over.annihilated", words, { system, stage: hit.stage, tech_level, attack_type, actions, reduction }),
    );
    return;
  }

  stats.attacks_survived += 1;
  unlockAchievement(game, "Survivor");
  const saviour = SAVED_BY[saved_by];
  const words = `⚠️ ${severity} ATTACK FROM ${upper(system)} ⚠️

The ${type} has struck Earth.
Support: -${support_loss}% | Funding: -${funding_loss}%${defense}${saviour ? `\nWe survived only thanks to ${saviour}.` : "\nThe program survives, but at great cost."}`;
  const facts = { severity, system, attack_type, support_loss, funding_loss, saved_by };
  emit(game, "attack_resolved", text("event.attack_resolved", words, { ...facts, actions, reduction }), { ...facts, actions_taken_ids: actions, damage_reduction_pct: reduction });
  if (state.funding < 20 || state.public_support < 10)
    endGame(
      game,
      text("gameover.attack_shutdown", `The program was shut down after the attack from ${system}.`, { system }),
      text("event.game_over.attack_shutdown", "Public support and funding have collapsed. The contact program is shut down."),
    );
}
