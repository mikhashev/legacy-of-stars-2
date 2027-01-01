/**
 * The contextual hints (GDD 10, DEMO_PLAN 8.5): no tutorial wall, one line at the moment it
 * is needed, each shown once. This file decides which hint, if any, the present moment calls
 * for; it reads the state and changes nothing.
 */
import type { HintId, UIState } from "../store";
import type { TextParams } from "../types";
import { distanceParams } from "./text";

export interface ActiveHint {
  id: HintId;
  /** Which region the hint sits beside. */
  anchor: "sky" | "dossier-head" | "dossier-foot" | "ribbon";
  params?: TextParams;
}

/** True while a sheet, a dialog or a scene lies over the board: a hint waits under it. */
function covered(state: UIState): boolean {
  return Boolean(state.dialog || state.sheet || state.modalEvent || state.summaryResult || state.pendingDoctrine);
}

/**
 * The hint the present moment calls for, or null. Later moments outrank earlier ones.
 * `underCover` asks what would be shown if nothing lay over the board: a hint that is only
 * covered has not had its moment pass.
 */
export function activeHint(state: UIState, underCover = false): ActiveHint | null {
  const view = state.view;
  if (!view || state.phase !== "main" || state.hintsOff) return null;
  if (view.game_over || view.demo?.ended) return null;
  if (!underCover && covered(state)) return null;
  const unseen = (id: HintId): boolean => !state.hintsSeen.includes(id);
  const messages = view.systems.flatMap((system) => system.messages_sent);

  if (unseen("silence") && messages.some((message) => message.fate === "unanswered")) {
    return { id: "silence", anchor: "ribbon" };
  }
  if (unseen("reply_window") && messages.some((message) => message.fate === "in_flight" && message.expected_reply_year !== undefined)) {
    const first = messages.find((message) => message.fate === "in_flight" && message.expected_reply_year !== undefined);
    return { id: "reply_window", anchor: "ribbon", params: { year: first?.expected_reply_year ?? view.year } };
  }
  if (unseen("handover") && view.status.action_points <= 0) {
    return { id: "handover", anchor: "dossier-foot" };
  }
  const selected = state.selectedSystem ? view.systems.find((system) => system.name === state.selectedSystem) : undefined;
  if (unseen("observed") && selected) {
    return {
      id: "observed",
      anchor: "dossier-head",
      params: { star: selected.name, year: selected.observed_year, ...distanceParams(selected.distance) },
    };
  }
  if (unseen("select") && !selected) return { id: "select", anchor: "sky" };
  return null;
}
