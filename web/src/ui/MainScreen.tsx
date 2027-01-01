/**
 * The main screen (DEMO_PLAN section 2): the sky is the board, full-bleed, with exactly
 * three persistent regions over it: status top-left, dossier right, Light Ribbon bottom.
 * Everything else is a sheet opened on demand or a scene that stops the game.
 */
import { useEffect, useRef } from "preact/hooks";
import type { Store } from "../store";
import type { ViewState } from "../types";
import { AdvanceDialog, DefenseDialog, DoctrineModal, EventDialog, EventModal, SummaryModal, SystemDialog, TextDialog, ThreatDialog } from "./Dialogs";
import { Dossier } from "./Dossier";
import { EndCard } from "./EndCard";
import { Hints } from "./Hints";
import { handleKey } from "./keys";
import { Ribbon } from "./Ribbon";
import { SceneHost, type SceneControls } from "./SceneHost";
import { Sheets } from "./Sheets";
import { StatusRegion } from "./StatusRegion";
import { Toast } from "./Toast";

export function MainScreen({ view, store }: { view: ViewState; store: Store }) {
  const state = store.state;
  const scene = useRef<SceneControls | null>(null);

  // Registered once: the handler reads `store.state` when the key is pressed rather than
  // closing over a snapshot, so the keystroke right after a dialog closes is never lost.
  useEffect(() => {
    const handler = (event: KeyboardEvent): void => handleKey(event, store, scene.current);
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [store]);

  const demo = view.demo?.ended ? view.demo : null;

  return (
    <main class="main-screen" data-sheet={state.sheet ?? ""}>
      <SceneHost view={view} store={store} controls={scene} />
      <div class="hud">
        <StatusRegion view={view} store={store} scene={scene} />
        <Dossier view={view} store={store} />
        <Ribbon view={view} store={store} />
        <Hints store={store} />
      </div>

      <Sheets view={view} store={store} />

      {/* Dialogs driven by ActionSpec.needs (docs/reference/web_contract.md 2 and 3). */}
      {state.dialog?.kind === "system" && <SystemDialog view={view} spec={state.dialog.spec} store={store} />}
      {state.dialog?.kind === "text" && <TextDialog view={view} system={state.dialog.system} store={store} />}
      {state.dialog?.kind === "threat" && <ThreatDialog view={view} store={store} />}
      {state.dialog?.kind === "defense" && <DefenseDialog view={view} store={store} />}
      {state.dialog?.kind === "event" && <EventDialog view={view} store={store} />}
      {state.dialog?.kind === "advance" && <AdvanceDialog view={view} store={store} />}

      {/* Big events, one at a time. */}
      {state.modalEvent && <EventModal event={state.modalEvent} view={view} store={store} />}

      {state.summaryResult && <SummaryModal store={store} result={state.summaryResult} />}

      {/* The doctrine choice blocks everything else (docs/reference/web_contract.md 4). */}
      {state.pendingDoctrine && <DoctrineModal needs={state.pendingDoctrine} store={store} />}

      {demo && !state.modalEvent && <EndCard view={view} demo={demo} store={store} />}

      {state.toast && <Toast notice={state.toast} store={store} />}
    </main>
  );
}
