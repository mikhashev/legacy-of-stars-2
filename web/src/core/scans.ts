/** Deep scans: looking for the last message of a dead civilization. */
import { ONE_AP, addEvidence, atMost100, noActionPoints, noteAction, percent100, starNotFound, unlockAchievement, type Game } from "./game";
import { noteNews } from "./interest";
import { scan, type Rewards } from "./swanSongs";
import type { Star } from "./star";
import { WATCHED_FROM } from "./starView";
import { text, type Text, type Words } from "./textkeys";
import { wholePercent } from "./techTree";

const isFound = (game: Game, star: Star): boolean => game.swan_songs.songs.get(star.name)?.discovered ?? false;
/** Stars known to be dead where nothing was looked for in vain yet. Whether one left anything is what the scan is for. */
export const scanTargets = (game: Game): string[] =>
  [...game.stars.values()]
    .filter((star) => star.knowledge >= WATCHED_FROM && star.has_civilization && star.is_extinct && !game.scanned.has(star.name) && !isFound(game, star))
    .map((star) => star.name);

function refusal(game: Game, star: Star): Words | null {
  // Before it is said whether the star is dead: of an unstudied one that would be news.
  if (star.knowledge < WATCHED_FROM) return text("message.scan.study_first", "Study the system first: 20% knowledge is needed before a deep scan.", { percent: WATCHED_FROM });
  const system = star.name;
  if (!star.has_civilization || !star.is_extinct) return text("message.scan.not_a_candidate", `${system} is not a candidate for a deep scan.`, { system });
  return game.state.action_points < 1 ? noActionPoints() : null;
}

const LINE = "=".repeat(60);

export function listenForSwanSong(game: Game, system: string): void {
  const star = game.stars.get(system);
  const refused = star ? refusal(game, star) : starNotFound(system);
  if (!star || refused) {
    game.message = refused!;
    return;
  }
  game.state.action_points -= 1;
  noteAction(game, "listen_swan_song", text("log.listen_swan_song", `Deep scan of ${system}`, { system }), ONE_AP);
  if (!star.has_swan_song) {
    game.scanned.add(system);
    const words = `Deep scan of ${system} complete.

No data archives detected. This civilization left no final transmission.
Their ending remains a mystery.`;
    game.message = text("message.scan.nothing", words, { system });
    return;
  }

  const found = scan(game.swan_songs, system, star.knowledge, game.stream, game.writer);
  if ("error" in found) {
    game.message = found.error;
    return;
  }
  const { category, message: song, rewards: gains } = found;
  const rewards = [...collect(game, gains), text("message.scan.reward.fermi", "+2 Fermi Evidence (Extinction)", { n: 2 })];
  addEvidence(game, "extinction_evidence", 2);
  game.stats.swan_songs_found += 1;
  noteNews(game);
  unlockAchievement(game, "Archivist");

  const years = star.extinct_years_ago;
  const words = `
${LINE}
🕊️ SWAN SONG DISCOVERED: ${system.toUpperCase()} 🕊️
${LINE}

Category: ${category.toUpperCase()}
Extinct: ${years} years ago

${song}

${LINE}
REWARDS: ${rewards.join(" | ")}
${gains.message}
${LINE}
`;
  const ancient = gains.message.endsWith(" (Ancient civilization bonus!)");
  game.message = text("message.scan.found", words, { system, category, years, song, rewards, ancient });
}

/** Takes what a last message brings, and names it. */
function collect({ state }: Game, { knowledge, research_points: rp, public_support: support, tech_hint, tech_discount }: Rewards): Text[] {
  const named: Text[] = [];
  if (knowledge !== undefined) {
    state.knowledge_base = atMost100(state.knowledge_base + knowledge);
    named.push(text("message.scan.reward.knowledge", `+${knowledge} Knowledge`, { n: knowledge }));
  }
  state.research_points += rp;
  named.push(text("message.scan.reward.rp", `+${rp} RP`, { n: rp }));
  if (support !== undefined) {
    state.public_support = percent100(state.public_support + support);
    named.push(
      support > 0
        ? text("message.scan.reward.support_up", `+${support}% Support`, { percent: support })
        : text("message.scan.reward.support_down", `${support}% Support`, { percent: support }),
    );
  }
  if (tech_hint) named.push(text("message.scan.reward.tech_hint", "Tech Hint Unlocked"));
  if (tech_discount !== undefined) {
    const percent = wholePercent(tech_discount);
    named.push(text("message.scan.reward.discount", `${percent}% discount on next tech!`, { percent }));
  }
  return named;
}
