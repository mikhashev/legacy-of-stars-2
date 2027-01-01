/**
 * One contextual hint on screen (GDD 10): a line beside the region it is about, shown once.
 * It leaves when the player says so or when the moment it belongs to has passed.
 *
 * i18n-keys: hint.*
 */
import { useEffect } from "preact/hooks";
import { t } from "../i18n/index";
import type { Store, Tab } from "../store";
import { type ActiveHint, activeHint } from "./hintRules";
import { Rich } from "./text";

/** In the compact layout a hint stands on the tabs that show what it is about. */
const ON_TABS: Record<ActiveHint["anchor"], readonly Tab[]> = {
  sky: ["sky"],
  "dossier-head": ["sky", "star"],
  "dossier-foot": ["sky", "star", "earth"],
  ribbon: ["sky", "flight"],
};

export function Hints({ store, compact = false }: { store: Store; compact?: boolean }) {
  const active = activeHint(store.state);
  const hint = active && compact && !ON_TABS[active.anchor].includes(store.state.tab) ? null : active;
  const id = hint?.id ?? null;
  const generation = store.state.view?.generation ?? 0;
  // A hint that was on screen and is no longer called for has been seen: it is not shown
  // again. One that a sheet merely covers comes back when the sheet is closed; one that was
  // on screen through a handover has had its generation.
  useEffect(() => {
    if (id === null) return;
    return () => {
      const now = store.state;
      if (activeHint(now, true)?.id !== id || (now.view?.generation ?? 0) !== generation) store.markHintSeen(id);
    };
  }, [id, generation, store]);
  if (!hint) return null;
  return (
    <aside class="hint" data-testid="hint" data-hint={hint.id} data-anchor={hint.anchor} role="status">
      <p class="hint-text">
        <Rich k={compact && hint.id === "select" ? "hint.select_touch" : `hint.${hint.id}`} {...(hint.params ? { params: hint.params } : {})} />
      </p>
      <button type="button" class="quiet-link" data-testid="hint-dismiss" onClick={() => store.markHintSeen(hint.id)}>
        {t("hint.dismiss")}
      </button>
    </aside>
  );
}
