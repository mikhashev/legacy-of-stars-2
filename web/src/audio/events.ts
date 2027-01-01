/**
 * What the engine did, as a cue (DEMO_PLAN 8.6). A cue never says more than the screen:
 * `launch_light` answers `attack_warning`, which the engine emits when the light of a launch
 * arrives, not when the fleet leaves.
 */
import type { AppliedAction } from "../bus";
import type { GameEvent } from "../types";
import type { CueName } from "./names";

export function cueForAction(action: AppliedAction): CueName | null {
  if (action.id === "send_message") return "transmit";
  if (action.id === "advance_generation") return "handover";
  return null;
}

export function cueForEvent(event: GameEvent): CueName | null {
  switch (event.kind) {
    case "response_received":
      return event.data.first ? "contact" : "arrival";
    case "attack_warning":
      return "launch_light";
    case "attack_resolved":
      return "strike";
    default:
      return null;
  }
}
