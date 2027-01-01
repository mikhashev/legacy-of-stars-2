/**
 * Key bindings (GDD 11). Every binding is by physical key (`KeyboardEvent.code`), so R, J, P
 * and the rest stay where they are on a Russian layout. Mouse first; the keyboard covers
 * everything; Tab is left to the browser, so focus still walks every control.
 *
 * Two deviations from the GDD's table. Stars are stepped through with [ and ] instead of
 * Tab and Shift+Tab, because taking Tab would take keyboard focus away from the buttons.
 * Escape with nothing open and nothing selected does nothing: it never opens a menu, so a
 * player who presses it once too often is not thrown onto another screen.
 */
import type { Store } from "../store";
import type { ActionId } from "../types";
import { VERB_CODES, specOf } from "./actions";
import { activeHint } from "./hintRules";
import type { SceneControls } from "./SceneHost";

/** One row of the help sheet's key table: `keys.<id>` describes it. A `key.*` entry is a named key. */
export interface KeyRow {
  id: string;
  keys: string[];
}

export const KEY_ROWS: readonly KeyRow[] = [
  { id: "select", keys: ["[", "]"] },
  { id: "verbs", keys: ["1", "2", "3", "4"] },
  { id: "handover", keys: ["key.enter"] },
  { id: "undo", keys: ["Ctrl+Z"] },
  { id: "sheets", keys: ["R", "J", "P", "L", "G"] },
  { id: "ribbon", keys: [",", "."] },
  { id: "camera", keys: ["H", "F", "O", "Z"] },
  { id: "save", keys: ["S"] },
  { id: "help", keys: ["F1"] },
  { id: "escape", keys: ["key.escape"] },
];

const SHEET_CODES = {
  KeyR: "technology",
  KeyJ: "journal",
  KeyP: "programme",
  KeyL: "stars",
  KeyG: "glossary",
} as const;

/** True while the keystroke belongs to a text field. */
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.tagName === "TEXTAREA" || target.tagName === "SELECT") return true;
  return target instanceof HTMLInputElement && !["range", "checkbox", "radio", "button", "file"].includes(target.type);
}

/** True when Enter or Space on this element already means "press it". */
function isControl(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.closest("button, a, summary, input, select, textarea") !== null;
}

/** Moves keyboard focus along the Light Ribbon; a focused mark shows its caption. */
function stepRibbon(step: 1 | -1): void {
  const marks = [...document.querySelectorAll<HTMLElement>('[data-testid="ribbon-item"]')];
  if (marks.length === 0) return;
  const at = marks.indexOf(document.activeElement as HTMLElement);
  const next = at === -1 ? (step === 1 ? 0 : marks.length - 1) : (at + step + marks.length) % marks.length;
  marks[next]?.focus();
}

function escape(store: Store): void {
  const state = store.state;
  // Closes whatever is on top. The doctrine choice cannot be escaped: it has no cancel path
  // in the engine either.
  if (state.dialog) store.closeDialog();
  else if (state.modalEvent) store.dismissModal();
  else if (state.summaryResult) store.closeSummary();
  else if (state.sheet) store.closeSheet();
  else if (state.selectedSystem) store.selectSystem(null);
  else {
    const hint = activeHint(state);
    if (hint) store.markHintSeen(hint.id);
  }
}

/** The main screen's key handler. `scene` is null until the sky has loaded. */
export function handleKey(event: KeyboardEvent, store: Store, scene: SceneControls | null): void {
  const state = store.state;
  const view = state.view;
  // A key with Alt or the system key belongs to the browser or the OS, never to the game.
  if (event.metaKey || event.altKey) return;
  const typing = isTyping(event.target);
  // preventDefault only per key the game consumed, so F5, F12 and find-in-page keep working.
  const claim = (): void => event.preventDefault();
  const covered = state.dialog !== null || state.modalEvent !== null || state.summaryResult !== null || state.pendingDoctrine !== null;
  const over = view?.game_over === true || view?.demo?.ended === true;

  if (event.ctrlKey) {
    if (event.code === "KeyZ" && !typing && !covered && !state.busy && !over) {
      claim();
      void store.undoLastAction();
    }
    return;
  }
  if (event.code === "Escape") {
    claim();
    escape(store);
    return;
  }
  if (typing) return;
  if (event.code === "F1") {
    claim();
    store.toggleSheet("help");
    return;
  }
  if (event.code === "Enter" || event.code === "NumpadEnter") {
    if (isControl(event.target)) return;
    if (state.dialog?.kind === "advance") {
      claim();
      store.confirmAdvance();
      return;
    }
    const handover = view && !covered && !state.busy && !over ? specOf(view, "advance_generation") : null;
    if (handover) {
      claim();
      store.openAction(handover);
    }
    return;
  }
  if (covered || state.busy || !view) return;

  const sheet = SHEET_CODES[event.code as keyof typeof SHEET_CODES];
  if (sheet) {
    claim();
    store.toggleSheet(sheet);
    return;
  }
  // Everything below acts on the sky, which a sheet is covering.
  if (state.sheet) return;

  switch (event.code) {
    case "BracketRight":
      claim();
      store.selectByDistance(1);
      return;
    case "BracketLeft":
      claim();
      store.selectByDistance(-1);
      return;
    case "KeyH":
      claim();
      scene?.home();
      return;
    case "KeyF":
      claim();
      scene?.focus(state.selectedSystem);
      return;
    case "KeyO":
      claim();
      scene?.solar();
      return;
    case "KeyZ":
      claim();
      store.toggleScale();
      return;
    case "KeyS":
      claim();
      void store.quickSave();
      return;
    case "Period":
      claim();
      stepRibbon(1);
      return;
    case "Comma":
      claim();
      stepRibbon(-1);
      return;
    default:
      break;
  }
  // Once the run is over the engine refuses every verb, so their keys are dead.
  if (over) return;
  const verb = (Object.keys(VERB_CODES) as ActionId[]).find((id) => VERB_CODES[id] === event.code);
  const spec = verb ? specOf(view, verb) : null;
  if (spec) {
    claim();
    store.act(spec);
  }
}
