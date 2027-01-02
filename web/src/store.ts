/**
 * The front-end's application state: one `Store` instance holds the current `ViewState`,
 * the event journal, the passing notice and whatever sheet, dialog or modal is open. UI
 * components never call the engine directly - they call a `Store` method, which calls
 * `EngineBridge`, applies the result and notifies subscribers. `useStore` is the Preact
 * hook that reads it.
 *
 * Nothing here invents game rules: every value shown comes from a `ViewState` or a
 * `PerformResult` the engine produced (bridge.ts / docs/reference/web_contract.md).
 */
import { useEffect, useState } from "preact/hooks";
import { EngineBridge, SaveRefused } from "./bridge";
import { publish } from "./bus";
import { DEFAULT_VOLUME, setVolume as setAudioVolume } from "./audio/index";
import { DEMO_SCENARIO, type DebugParams, debugParams, reportError } from "./debug";
import { referenceKnown, withPeople } from "./engineText";
import { t } from "./i18n/index";
import { personText } from "./person";
import { withLabel, saveNew, saveToSlot } from "./saves";
import type { ScaleMode } from "./scene/coords";
import type {
  ActionId,
  ActionParams,
  ActionSpec,
  DefenseKind,
  DoctrineNeeds,
  GameEvent,
  PerformResult,
  PerformResultOf,
  ProgressMessage,
  TextParams,
  UndoInfo,
  ViewState,
  WorldName,
} from "./types";
import { MODAL_EVENT_KINDS } from "./types";

export type Phase = "boot" | "start" | "opening" | "main";

/** One parameter dialog at a time; `spec` carries the action id and its cost back to the UI. */
export type Dialog =
  | { kind: "system"; spec: ActionSpec }
  | { kind: "text"; spec: ActionSpec; system: string }
  | { kind: "threat"; spec: ActionSpec }
  | { kind: "defense"; spec: ActionSpec; threat: number }
  | { kind: "event" }
  | { kind: "outreach"; spec: ActionSpec }
  | { kind: "advance" };

/** The four screens of the compact layout (ui/compact.ts). A wide window shows all at once. */
export const TABS = ["sky", "star", "flight", "earth"] as const;
export type Tab = (typeof TABS)[number];

/** What opens over the sky on demand; one at a time (GDD 8.3). */
export const SHEET_NAMES = [
  "technology",
  "journal",
  "programme",
  "stars",
  "saves",
  "settings",
  "glossary",
  "discoveries",
  "help",
] as const;
export type SheetName = (typeof SHEET_NAMES)[number];

/** The contextual hints of the first minutes, each shown once (GDD 10). */
export type HintId = "select" | "observed" | "reply_window" | "handover" | "silence";

export const HINT_IDS: readonly HintId[] = ["select", "observed", "reply_window", "handover", "silence"];

/**
 * A short line for the player. `key` is interface text; `english` is an engine sentence that
 * has no reference yet and is drawn inside `data-i18n-fallback` (DEMO_PLAN 5.7).
 */
export type Notice =
  | { key: string; params?: TextParams; tone: "refusal" | "note" }
  | { english: string; tone: "refusal" | "note" };

const JOURNAL_LIMIT = 500;

export interface UIState {
  phase: Phase;
  bootProgress: ProgressMessage | null;
  bootError: string | null;
  view: ViewState | null;
  busy: boolean;
  events: GameEvent[];
  modalQueue: GameEvent[];
  modalEvent: GameEvent | null;
  dialog: Dialog | null;
  /** The sheet open over the sky, if any. */
  sheet: SheetName | null;
  /** The tab of the compact layout; nothing in a wide window reads it. */
  tab: Tab;
  pendingDoctrine: DoctrineNeeds | null;
  /** The star whose system was last asked for; a fresh object per request (SceneHost). */
  systemAsked: { star: string } | null;
  toast: Notice | null;
  wowResult: PerformResult | null;
  wowComposerOpen: boolean;
  summaryResult: PerformResult | null;
  /** The star picked on the map: the default system for the next system-needing action. */
  selectedSystem: string | null;
  /** Which radial scale the map draws in; "compressed" is `k * ln(1 + d/d0)`. */
  mapScale: ScaleMode;
  /**
   * The events of the most recent `perform()` only - the map plays these as one-off flashes
   * (`StarMap.playEvents`). A fresh array per call, so a Preact effect keyed on it fires
   * exactly once per action; `events` above stays the full journal.
   */
  lastEvents: GameEvent[];
  /** W4 "Reduce effects": no nebula, no flashes. Persisted in localStorage. */
  reduceEffects: boolean;
  /**
   * The session's undo stack after the last `perform()` (docs/reference/web_contract.md 7). The engine owns
   * it; this is only what the last result said, so the "Undo last" button can be enabled
   * without asking again.
   */
  undo: UndoInfo;
  /** Master volume, 0 to 1. Persisted; handed to the sound layer. */
  volume: number;
  /** Hints already shown (each is shown once), and the switch that silences them all. */
  hintsSeen: readonly HintId[];
  hintsOff: boolean;
}

/** Where the display preferences are remembered between sessions. */
const REDUCE_EFFECTS_KEY = "los.reduceEffects";
const VOLUME_KEY = "los.volume";
const HINTS_SEEN_KEY = "los.hintsSeen";
const HINTS_OFF_KEY = "los.hintsOff";


/** What a player is told when localStorage refuses a write (quota, private mode, disabled). */
const STORAGE_FAILURE: Notice = { key: "toast.storage_failed", tone: "refusal" };

function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    // Private mode, or storage disabled: the preference still works, it just does not persist.
    return null;
  }
}

function writeStored(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Not persisting a preference is not worth telling the player about.
  }
}

function loadVolume(): number {
  const stored = Number(readStored(VOLUME_KEY) ?? "");
  return readStored(VOLUME_KEY) !== null && Number.isFinite(stored) ? Math.min(1, Math.max(0, stored)) : DEFAULT_VOLUME;
}

function loadHintsSeen(): HintId[] {
  const stored = (readStored(HINTS_SEEN_KEY) ?? "").split(",");
  return HINT_IDS.filter((id) => stored.includes(id));
}

/** The engine's answer to an action as a notice: its reference when it has one. */
function noticeOf(result: PerformResult, tone: Notice["tone"]): Notice | null {
  if (referenceKnown(result.message_key, result.message_params)) {
    return { key: result.message_key, ...(result.message_params ? { params: withPeople(result.message_params) } : {}), tone };
  }
  return result.message ? { english: result.message, tone } : null;
}

/**
 * The events shown as a scene of their own: the engine's list, and the first reply from
 * another civilization, which the design stops the game for (GDD 8.3).
 */
function stopsTheGame(event: GameEvent): boolean {
  return MODAL_EVENT_KINDS.includes(event.kind) || (event.kind === "response_received" && event.data.first);
}

/** Actions whose answer the player should read at once and that open nothing of their own. */
const SPOKEN_ACTIONS: ReadonlySet<ActionId> = new Set<ActionId>([
  "send_message",
  "focus_research",
  "public_outreach",
  "research_tech",
  "choose_doctrine",
  "defend",
  "consult_advisor",
  "listen_swan_song",
  "genesis_seed",
  "respond_event",
  "undo",
]);

function loadReduceEffects(): boolean {
  return readStored(REDUCE_EFFECTS_KEY) === "1";
}

function describe(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

const initialState: UIState = {
  phase: "boot",
  bootProgress: null,
  bootError: null,
  view: null,
  busy: false,
  events: [],
  modalQueue: [],
  modalEvent: null,
  dialog: null,
  sheet: null,
  tab: "sky",
  pendingDoctrine: null,
  systemAsked: null,
  toast: null,
  wowResult: null,
  wowComposerOpen: false,
  summaryResult: null,
  selectedSystem: null,
  mapScale: "compressed",
  lastEvents: [],
  reduceEffects: loadReduceEffects() || debugParams.reduce,
  undo: { available: false, depth: 0 },
  volume: loadVolume(),
  hintsSeen: loadHintsSeen(),
  hintsOff: readStored(HINTS_OFF_KEY) === "1",
};

export class Store {
  state: UIState = initialState;
  readonly bridge: EngineBridge;

  private readonly listeners = new Set<() => void>();

  /** Whether the "storage is full" toast has already been shown for an autosave this session. */
  private autosaveFailureReported = false;

  /** Set when `view.game_over` turns true; cleared once the final report has been opened. */
  private gameOverReportPending = false;
  private gameOverReportSeen = false;

  constructor() {
    this.bridge = new EngineBridge({ core: debugParams.core, onProgress: (bootProgress) => this.patch({ bootProgress }) });
    setAudioVolume(this.state.volume);
    this.bridge.ready
      .then(() => this.startFromParams(debugParams))
      .catch((error: unknown) => this.patch({ bootError: describe(error) }));
  }

  /**
   * The start the URL asked for (debug.ts, DEMO_PLAN 5.4): `demo=1` and `seed=` skip the
   * start screen, and `gen=` replays the demo's reference line of play. With neither, or
   * when the game could not be started, the start screen is shown as always.
   */
  private async startFromParams(params: DebugParams): Promise<void> {
    if (params.demo) {
      await this.newGame(undefined, DEMO_SCENARIO);
      if (params.gen !== null && this.state.view) {
        try {
          const result = await this.perform("demo_replay", { generation: params.gen });
          if (result.ok && result.state?.wow.decided) this.enterMain();
          // Not the state the URL asked for: a frame taken now would show the wrong moment.
          else if (!result.ok) reportError(`gen=${params.gen}: demo_replay was refused: ${result.message}`);
        } catch (error) {
          reportError(`gen=${params.gen}: demo_replay failed: ${describe(error)}`);
        }
      }
    } else if (params.seed !== null) {
      await this.newGame(params.seed);
    }
    if (this.state.phase === "boot") this.patch({ phase: "start" });
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private patch(partial: Partial<UIState>): void {
    this.state = { ...this.state, ...partial };
    for (const listener of this.listeners) listener();
  }

  /** An interface line by its key; the engine's own answers go through `noticeOf`. */
  showToast(key: string, params?: TextParams, tone: Notice["tone"] = "refusal"): void {
    this.patch({ toast: { key, ...(params ? { params } : {}), tone } });
  }

  private showNotice(notice: Notice | null): void {
    if (notice) this.patch({ toast: notice });
  }

  dismissToast(): void {
    this.patch({ toast: null });
  }

  /* ------------------------------------------------------------ engine calls */

  async newGame(seed?: number, scenario?: string, world?: WorldName): Promise<void> {
    this.patch({ busy: true });
    try {
      const view = await this.bridge.newGame(seed, scenario, world);
      this.enterGame(view, "new");
    } catch (error) {
      this.showToast("toast.new_game_failed", { reason: describe(error) });
    } finally {
      this.patch({ busy: false });
    }
  }

  async loadFromText(text: string): Promise<void> {
    try {
      await this.loadSave(text);
    } catch (error) {
      this.showToast("toast.load_failed", { reason: error instanceof SaveRefused ? error.reason : describe(error) });
    }
  }

  /** Loads a save and rejects when the engine refuses it; `window.__los.load` is this. */
  async loadSave(text: string): Promise<void> {
    this.patch({ busy: true });
    try {
      const view = await this.bridge.load(text);
      this.enterGame(view, "load");
    } finally {
      this.patch({ busy: false });
    }
  }

  /**
   * `select=<star name>` in the URL: that star is selected when the map is entered. It is
   * looked for only then, in the state the map opens on: the 1977 decision and a replay
   * (`gen=`) both add stars, so the list a game starts with is not the list to check.
   */
  private selectionFromParams(view: ViewState | null): string | null {
    const wanted = debugParams.select;
    if (wanted === null || !view) return null;
    if (view.systems.some((s) => s.name === wanted)) return wanted;
    reportError(`select=${wanted}: no such star in this game`);
    return null;
  }

  private enterGame(view: ViewState, reason: "new" | "load"): void {
    this.autosaveFailureReported = false;
    this.gameOverReportSeen = false;
    // Loading a finished save is the other way `game_over` arrives - with no `game_over`
    // event to dismiss first, so the report opens as soon as the map is up.
    this.gameOverReportPending = view.game_over;
    this.patch({
      view,
      phase: view.wow.decided ? "main" : "opening",
      events: [],
      modalQueue: [],
      modalEvent: null,
      dialog: null,
      sheet: null,
      tab: "sky",
      pendingDoctrine: null,
      systemAsked: null,
      wowResult: null,
      wowComposerOpen: false,
      summaryResult: null,
      // Straight to the map (a loaded save): the star is looked for now. Otherwise `enterMain` does.
      selectedSystem: view.wow.decided ? this.selectionFromParams(view) : null,
      lastEvents: [],
      undo: { available: false, depth: 0 },
    });
    publish("game", { reason, view });
    this.maybeOpenGameOverReport();
  }

  backToStart(): void {
    this.autosaveFailureReported = false;
    this.gameOverReportPending = false;
    this.gameOverReportSeen = false;
    // Display preferences are not part of a game, so they survive it.
    const { reduceEffects, volume, hintsSeen, hintsOff } = this.state;
    this.patch({ ...initialState, phase: "start", reduceEffects, volume, hintsSeen, hintsOff });
    publish("game", { reason: "end", view: null });
  }

  /** Runs a bridge.perform() promise, applying its result and surfacing refusals as a toast. */
  private async runPerform(
    action: ActionId,
    params: Record<string, unknown>,
    promise: Promise<PerformResult>,
  ): Promise<PerformResult> {
    this.patch({ busy: true });
    try {
      const result = await promise;
      this.applyResult(result);
      if (!result.ok) this.showNotice(noticeOf(result, "refusal"));
      else {
        // What the engine says an action did (a transmission's reply year, a study's result)
        // used to sit in a panel of its own; it is a passing note now, and the journal keeps it.
        if (SPOKEN_ACTIONS.has(action)) this.showNotice(noticeOf(result, "note"));
        this.publishResult(action, params, result);
      }
      return result;
    } catch (error) {
      this.showToast("toast.failed", { reason: describe(error) });
      throw error;
    } finally {
      // Always, on every path: a stuck `busy` disables every button and hotkey for good.
      this.patch({ busy: false });
    }
  }

  /**
   * Tells the bus what the engine just did (bus.ts): the applied action, then its events in
   * the engine's order. Called after `applyResult`, so a subscriber that reads the state
   * sees the one the action produced.
   */
  private publishResult(action: ActionId, params: Record<string, unknown>, result: PerformResult): void {
    publish("action", {
      id: action,
      params,
      generation: result.state?.generation ?? this.state.view?.generation ?? 0,
    });
    for (const event of result.events) publish("event", event);
  }

  async perform<A extends ActionId>(action: A, params?: ActionParams[A]): Promise<PerformResultOf<A>> {
    return this.runPerform(action, params ?? {}, this.bridge.perform(action, params)) as Promise<
      PerformResultOf<A>
    >;
  }

  /** Same as `perform`, but for call sites (dialogs) that only know the action id at run time. */
  private performDynamic(action: ActionId, params: Record<string, unknown>): Promise<PerformResult> {
    // The dialog was opened from `state.actions`, so `action` and `params` already match what
    // the engine asked for (ViewState.actions[].needs); TypeScript just cannot see that here.
    return this.runPerform(action, params, this.bridge.perform(action, params as ActionParams[ActionId]));
  }

  private applyResult(result: PerformResult): void {
    const events = [...this.state.events, ...result.events].slice(-JOURNAL_LIMIT);
    const modalQueue = [...this.state.modalQueue, ...result.events.filter(stopsTheGame)];
    // The doctrine modal blocks every other perform() call (openAction, advanceGeneration and
    // openSheet all refuse while it is set), so the only way to reach this with a pending
    // doctrine is answering it via choose_doctrine - which never itself returns `needs`.
    // Anything other than a fresh doctrine request clears it; nothing here can be stale.
    const view = result.state ?? this.state.view;
    // A selection only survives while the engine still lists that system.
    const selectedSystem =
      this.state.selectedSystem && view?.systems.some((s) => s.name === this.state.selectedSystem)
        ? this.state.selectedSystem
        : null;
    // The end card is the last word: a note about the turn before it does not stay on top.
    const justEnded = view?.demo?.ended === true && this.state.view?.demo?.ended !== true;
    this.patch({
      ...(justEnded ? { toast: null } : {}),
      view,
      events,
      modalQueue,
      pendingDoctrine: result.needs && result.needs.kind === "doctrine" ? result.needs : null,
      selectedSystem,
      lastEvents: result.events,
      // An older engine build without the undo block leaves the button switched off rather
      // than offering an action it would refuse.
      undo: result.undo ?? { available: false, depth: 0 },
    });
    if (view?.game_over && !this.gameOverReportSeen) this.gameOverReportPending = true;
    this.popModal();
    this.maybeOpenGameOverReport();
  }

  private popModal(): void {
    if (this.state.modalEvent || this.state.modalQueue.length === 0) return;
    const [next, ...rest] = this.state.modalQueue;
    this.patch({ modalEvent: next ?? null, modalQueue: rest });
  }

  /**
   * The run is over: once the player has dismissed the `game_over` modal and nothing else is
   * queued behind it, the final report opens on its own - the console prints
   * it at the end of `play()`, and a browser player should not have to find it in the menu.
   * Only ever once per game; `Close` on the report leaves the banner to reopen it.
   */
  private maybeOpenGameOverReport(): void {
    if (!this.gameOverReportPending) return;
    if (this.state.modalEvent || this.state.modalQueue.length > 0) return;
    this.gameOverReportPending = false;
    this.gameOverReportSeen = true;
    void this.openSummary();
  }

  dismissModal(): void {
    this.patch({ modalEvent: null });
    this.popModal();
    this.maybeOpenGameOverReport();
  }

  /** From the `philosophical_event` modal: dismiss it and open the response dialog right away. */
  respondToPendingEventNow(): void {
    this.patch({ modalEvent: null, dialog: { kind: "event" } });
    this.popModal();
  }

  /* ------------------------------------------------------------ opening scene */

  openWowComposer(): void {
    this.patch({ wowComposerOpen: true });
  }

  closeWowComposer(): void {
    this.patch({ wowComposerOpen: false });
  }

  async wowReply(text: string): Promise<void> {
    const result = await this.perform("wow_reply", { text });
    this.patch({ wowComposerOpen: false, wowResult: result });
  }

  async wowSilent(): Promise<void> {
    const result = await this.perform("wow_silent", {});
    this.patch({ wowResult: result });
  }

  enterMain(): void {
    this.patch({
      phase: "main",
      wowResult: null,
      selectedSystem: this.state.selectedSystem ?? this.selectionFromParams(this.state.view),
    });
  }

  /* ------------------------------------------------------------ action dialogs */

  openAction(spec: ActionSpec): void {
    if (this.state.pendingDoctrine) {
      this.showToast("toast.doctrine_first");
      return;
    }
    if (this.state.busy) return;
    if (spec.needs.length === 0) {
      // Handing over gets its own path: the player sees what the generation was spent on and
      // confirms. Everything else with no parameters just runs.
      if (spec.id === "advance_generation") this.patch({ dialog: { kind: "advance" }, sheet: null, toast: null });
      // A talk with Earth is a choice of words while a promise can still be made.
      else if (spec.id === "public_outreach" && spec.pledge) this.patch({ dialog: { kind: "outreach", spec }, sheet: null });
      else void this.performDynamic(spec.id, {});
      return;
    }
    if (spec.needs.includes("system")) {
      this.patch({ dialog: { kind: "system", spec }, sheet: null });
      return;
    }
    if (spec.needs.includes("tech")) {
      // Research is chosen on the technology sheet; there is no separate picker.
      this.patch({ sheet: "technology", dialog: null });
      return;
    }
    if (spec.needs.includes("threat")) {
      this.patch({ dialog: { kind: "threat", spec }, sheet: null });
      return;
    }
    if (spec.needs.includes("choice")) {
      this.patch({ dialog: { kind: "event" }, sheet: null });
      return;
    }
    reportError(`no dialog is wired up for the parameters ${spec.needs.join(", ")}`);
  }

  /**
   * A verb pressed in the dossier or by its key: straight at the selected star when the
   * engine would accept it there, otherwise through the picker.
   */
  act(spec: ActionSpec): void {
    // A verb is pressed on the sky: whatever sheet was open goes back to it.
    if (this.state.sheet && !spec.needs.includes("tech")) this.patch({ sheet: null });
    const selected = this.state.selectedSystem;
    if (selected && spec.needs.includes("system") && this.eligibleSystems(spec).includes(selected)) {
      this.startActionForSystem(spec, selected);
      return;
    }
    this.openAction(spec);
  }

  /** The stars an action may be pointed at: the engine's own list where it publishes one. */
  eligibleSystems(spec: ActionSpec): string[] {
    const view = this.state.view;
    if (!view) return [];
    if (spec.id === "genesis_seed") return view.genesis.targets;
    if (spec.id === "listen_swan_song") return view.swan_song_targets;
    return view.systems.map((system) => system.name);
  }

  closeDialog(): void {
    this.patch({ dialog: null });
  }

  speakToEarth(pledge: boolean): void {
    if (this.state.dialog?.kind !== "outreach" || this.state.busy) return;
    this.patch({ dialog: null });
    void this.perform("public_outreach", pledge ? { pledge: true } : {});
  }

  pickSystem(name: string): void {
    const dialog = this.state.dialog;
    if (!dialog || dialog.kind !== "system") return;
    this.patch({ selectedSystem: name });
    if (dialog.spec.needs.includes("text")) {
      this.patch({ dialog: { kind: "text", spec: dialog.spec, system: name } });
      return;
    }
    this.patch({ dialog: null });
    void this.performDynamic(dialog.spec.id, { system: name });
  }

  submitText(text: string): void {
    const dialog = this.state.dialog;
    if (!dialog || dialog.kind !== "text") return;
    this.patch({ dialog: null });
    void this.performDynamic(dialog.spec.id, { system: dialog.system, text });
  }

  /** A technology chosen on the technology sheet; a doctrine choice may follow (`needs`). */
  researchTech(techId: string): void {
    if (this.state.pendingDoctrine || this.state.busy) return;
    void this.performDynamic("research_tech", { tech: techId }).then(
      (result) => {
        // Researched: the sheet closes back into the sky, where the result is said.
        if (result.ok && this.state.sheet === "technology") this.patch({ sheet: null });
      },
      // `runPerform` has already told the player why.
      () => {},
    );
  }

  pickThreat(index: number): void {
    const dialog = this.state.dialog;
    if (!dialog || dialog.kind !== "threat") return;
    this.patch({ dialog: { kind: "defense", spec: dialog.spec, threat: index } });
  }

  pickDefense(defense: DefenseKind): void {
    const dialog = this.state.dialog;
    if (!dialog || dialog.kind !== "defense") return;
    this.patch({ dialog: null });
    void this.performDynamic(dialog.spec.id, { threat: dialog.threat, defense });
  }

  async respondEvent(choice: number): Promise<void> {
    this.patch({ dialog: null });
    await this.perform("respond_event", { choice });
  }

  async chooseDoctrine(choice: number): Promise<void> {
    const pending = this.state.pendingDoctrine;
    if (!pending) return;
    await this.perform("choose_doctrine", { tech: pending.tech_id, choice });
  }

  /* ------------------------------------------------------------ star map */

  /** Click on the map (or on a list row): the map's selection is the UI's current system. */
  selectSystem(name: string | null): void {
    // In the compact layout a star named in a list opens its own tab, and one put away leaves it.
    const { tab } = this.state;
    const next: Tab = name === null ? (tab === "star" ? "sky" : tab) : tab === "sky" ? "sky" : "star";
    if (next !== tab) this.patch({ tab: next });
    if (this.state.selectedSystem === name) return;
    this.patch({ selectedSystem: name });
    if (name !== null) this.markHintSeen("select");
  }

  /** Shows the star itself with its known planets: the sky's second zoom level, around it. */
  openSystem(name: string): void {
    this.patch({ selectedSystem: name, systemAsked: { star: name }, tab: "sky", sheet: null });
    this.markHintSeen("select");
  }

  /** The next star outward from the selected one (or the nearest), or the previous one. */
  selectByDistance(step: 1 | -1): void {
    const view = this.state.view;
    if (!view || view.systems.length === 0) return;
    const ordered = [...view.systems].sort((a, b) => a.distance - b.distance).map((system) => system.name);
    const at = this.state.selectedSystem ? ordered.indexOf(this.state.selectedSystem) : -1;
    const next = at === -1 ? (step === 1 ? 0 : ordered.length - 1) : (at + step + ordered.length) % ordered.length;
    this.selectSystem(ordered[next] ?? null);
  }

  toggleScale(): void {
    this.patch({ mapScale: this.state.mapScale === "compressed" ? "true" : "compressed" });
  }

  /**
   * The map's "Reduce effects" toggle. `StarMap` calls this with `true` on its own when frame
   * time stays over budget for two seconds; the player can turn it straight back off.
   */
  toggleReduceEffects(on?: boolean): void {
    const reduceEffects = on ?? !this.state.reduceEffects;
    if (reduceEffects === this.state.reduceEffects) return;
    this.patch({ reduceEffects });
    writeStored(REDUCE_EFFECTS_KEY, reduceEffects ? "1" : "0");
  }

  /** Master volume, 0 to 1: remembered, and handed to the sound layer at once. */
  setVolume(volume: number): void {
    const clamped = Math.min(1, Math.max(0, volume));
    this.patch({ volume: clamped });
    setAudioVolume(clamped);
    writeStored(VOLUME_KEY, String(clamped));
  }

  /* ------------------------------------------------------------ hints */

  markHintSeen(id: HintId): void {
    if (this.state.hintsSeen.includes(id)) return;
    const hintsSeen = [...this.state.hintsSeen, id];
    this.patch({ hintsSeen });
    writeStored(HINTS_SEEN_KEY, hintsSeen.join(","));
  }

  setHintsOff(off: boolean): void {
    this.patch({ hintsOff: off });
    writeStored(HINTS_OFF_KEY, off ? "1" : "0");
  }

  /** Settings: show every hint again from the first. */
  resetHints(): void {
    this.patch({ hintsSeen: [] });
    writeStored(HINTS_SEEN_KEY, "");
  }

  /**
   * Runs an action straight at one system, skipping the picker - the same path as choosing
   * that row in the picker, so `send_message` still stops at its text dialog. Used by the
   * selected-system card, where the system is already named on screen.
   */
  startActionForSystem(spec: ActionSpec, system: string): void {
    if (this.state.pendingDoctrine) {
      this.showToast("toast.doctrine_first");
      return;
    }
    if (this.state.busy) return;
    if (spec.needs.includes("text")) {
      this.patch({ dialog: { kind: "text", spec, system } });
      return;
    }
    this.patch({ dialog: null });
    void this.performDynamic(spec.id, { system });
  }

  /* ------------------------------------------------------------ tabs and sheets */

  openTab(tab: Tab): void {
    if (this.state.tab !== tab || this.state.sheet) this.patch({ tab, sheet: null });
  }

  /** Opens a sheet over the sky, closing whichever was open; refused mid-doctrine. */
  openSheet(name: SheetName): void {
    if (this.state.pendingDoctrine) return;
    this.patch({ sheet: name, dialog: null });
  }

  closeSheet(): void {
    this.patch({ sheet: null });
  }

  toggleSheet(name: SheetName): void {
    if (this.state.sheet === name) this.closeSheet();
    else this.openSheet(name);
  }

  async openSummary(): Promise<void> {
    const result = await this.perform("summary", {});
    this.patch({ summaryResult: result, dialog: null, sheet: null });
  }

  closeSummary(): void {
    this.patch({ summaryResult: null });
  }

  /* ------------------------------------------------------------ generation / saves */

  /**
   * "Undo last": steps one action back. The engine restores the program *and* the RNG, so
   * redoing the same action gives the same outcome - undo is a way to change your mind, not
   * a way to re-roll a reply (docs/reference/web_contract.md 7).
   */
  async undoLastAction(): Promise<void> {
    if (this.state.pendingDoctrine || this.state.busy) return;
    if (!this.state.undo.available) {
      this.showToast("toast.nothing_to_undo");
      return;
    }
    await this.perform("undo", {});
  }

  /**
   * The generation panel's row ✕: undo the action at `index` and every one logged after it.
   * The engine's undo is strictly a stack - there is no way to lift out one action from the
   * middle and redo the rest, because redoing would re-roll their random outcomes (an alien
   * reply, a doctrine result) and turn undo into a re-roll exploit. So "undo this row" means
   * walking the stack back past it: `log.length - index` steps, awaited one at a time so each
   * pop applies before the next is requested.
   */
  async undoRowAndLater(index: number): Promise<void> {
    if (this.state.pendingDoctrine || this.state.busy) return;
    if (!this.state.undo.available) {
      this.showToast("toast.nothing_to_undo");
      return;
    }
    const steps = (this.state.view?.generation_log.length ?? 0) - index;
    let done = 0;
    for (let i = 0; i < steps; i += 1) {
      const result = await this.perform("undo", {});
      if (!result.ok) break;
      done += 1;
    }
    if (done > 0) this.showToast("toast.undid", { count: done }, "note");
  }

  /** The end-of-generation confirmation (the console's "Advance? (y/n)"). */
  confirmAdvance(): void {
    if (this.state.dialog?.kind !== "advance") return;
    this.patch({ dialog: null });
    void this.advanceGeneration();
  }

  async advanceGeneration(): Promise<void> {
    if (this.state.pendingDoctrine) {
      this.showToast("toast.doctrine_first");
      return;
    }
    const result = await this.perform("advance_generation", {});
    if (!result.ok) return;
    const view = result.state;
    // The handover as a line of its own: the year and who holds the post now.
    if (view && !view.game_over && !view.demo?.ended) {
      this.showToast("handover.note", { year: view.year, director: personText(view.director.name) }, "note");
    }
    await this.autosave();
  }

  async autosave(): Promise<void> {
    try {
      const text = await this.bridge.save();
      if (!saveToSlot("autosave", withLabel(text, t("saves.autosave_label")))) {
        // Once per session: an autosave runs every generation, and a full quota does not
        // heal itself, so repeating this would bury every other message under the same one.
        if (!this.autosaveFailureReported) {
          this.autosaveFailureReported = true;
          this.showNotice(STORAGE_FAILURE);
        }
      }
    } catch (error) {
      this.showToast("toast.autosave_failed", { reason: describe(error) });
    }
  }

  /**
   * The console's `s` shortcut: overwrite the fixed "quicksave" slot without opening the menu
   * (matching `autosave()` below, not `manualSave` - a quicksave is one slot, not a new save
   * every press).
   */
  async quickSave(): Promise<void> {
    try {
      const text = await this.bridge.save();
      // saveToSlot/saveNew swallow the storage exception and report false: private mode, a
      // disabled storage API or a full quota. Never claim a save that did not happen.
      const label = t("saves.quicksave_label");
      if (!saveToSlot("quicksave", withLabel(text, label))) {
        this.showNotice(STORAGE_FAILURE);
        return;
      }
      this.showToast("toast.saved", { label }, "note");
    } catch (error) {
      this.showToast("toast.save_failed", { reason: describe(error) });
    }
  }

  async manualSave(label: string): Promise<void> {
    try {
      const text = await this.bridge.save();
      if (saveNew(withLabel(text, label)) === null) {
        this.showNotice(STORAGE_FAILURE);
        return;
      }
      this.showToast("toast.saved", { label }, "note");
    } catch (error) {
      this.showToast("toast.save_failed", { reason: describe(error) });
    }
  }

  async exportSave(): Promise<string> {
    return this.bridge.save();
  }

  /**
   * Debug only (`window.__los`, registered as the `ui` provider): draws a `ViewState` the
   * engine did not produce in this session, so a frame or a test can show a moment the
   * engine of this build cannot reach yet. `events` are applied as if an action had just
   * returned them. Display only; no action is valid against a previewed state.
   */
  preview(view: ViewState, options: { select?: string | null; events?: GameEvent[] } = {}): void {
    this.enterGame(view, "load");
    if (this.state.phase !== "main") this.enterMain();
    if (options.select !== undefined) this.selectSystem(options.select);
    if (options.events) this.applyResult({ ok: true, message: "", events: options.events, state: view, needs: null });
  }
}

/** Subscribes a component to `store`; re-renders on every state change. */
export function useStore(store: Store): UIState {
  const [, setTick] = useState(0);
  useEffect(() => store.subscribe(() => setTick((tick) => tick + 1)), [store]);
  return store.state;
}
