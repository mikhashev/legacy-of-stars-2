/**
 * The verbs on screen (DEMO_PLAN section 2): Observe, Transmit, Speak to Earth, Research,
 * Prepare, Hand over, and the situational ones the engine offers later. Engine action ids
 * are unchanged; this file only says where each verb sits and which key presses it.
 */
import type { ActionId, ActionSpec, ViewState } from "../types";

/** Verbs aimed at a star: full rows at the foot of the dossier, in this order. */
export const STAR_VERBS: readonly ActionId[] = ["focus_research", "send_message", "defend", "listen_swan_song", "genesis_seed"];

/** Verbs of the programme itself, drawn as a compact pair above "Hand over". */
export const PROGRAMME_VERBS: readonly ActionId[] = ["public_outreach", "research_tech"];

/** Offered only in some situations; rows of their own when the engine lists them. */
export const SITUATIONAL_VERBS: readonly ActionId[] = ["consult_advisor", "respond_event"];

/** The physical key of each verb (`KeyboardEvent.code`), so a layout cannot move it. */
export const VERB_CODES: Partial<Record<ActionId, string>> = {
  focus_research: "Digit1",
  send_message: "Digit2",
  public_outreach: "Digit3",
  defend: "Digit4",
  consult_advisor: "Digit5",
  listen_swan_song: "Digit6",
  genesis_seed: "Digit7",
  respond_event: "Digit8",
};

/** The engine's spec for one id, or null when it is not offering that action now. */
export function specOf(view: ViewState, id: ActionId): ActionSpec | null {
  return view.actions.find((action) => action.id === id) ?? null;
}

/**
 * The one verb drawn with the brighter border. It is a reading aid, not advice on what is
 * wise: with no action points left the only thing to do is hand over; with a star selected
 * and points to spend, looking is the verb that commits to nothing.
 */
export function recommendedVerb(view: ViewState, selected: string | null): ActionId | null {
  if (view.game_over || view.pending_event) return null;
  if (view.status.action_points <= 0) return "advance_generation";
  return selected ? "focus_research" : null;
}
