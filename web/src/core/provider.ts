/**
 * The seam through which written words enter the game: `src/text_provider.py`. The engine decides
 * whether a text comes and what it means, and a provider only writes it. A request is hidden-side
 * data: its `intent` is what the player has to work out from the words, so it is never shown.
 */
import type { Words } from "./textkeys";

export interface TextRequest {
  /**
   * `reply`: a living civilization, `intent` is its strategy. `swan_song`: a dead one's last
   * message, `intent` is its category. `wow_reply`, `director_draft`, and `special`, a one-off
   * message whose name is the `intent`.
   */
  readonly kind: "reply" | "swan_song" | "wow_reply" | "director_draft" | "special";
  readonly intent?: string | null;
  /** Who is writing, where that changes the voice. */
  readonly voice?: string | null;
  /** Facts the writer may use: names, years, the letter it is answering. */
  readonly context?: Readonly<Record<string, unknown>>;
}

/** Anything that can write the text a request asks for. */
export interface TextProvider {
  compose(request: TextRequest): Words;
}
