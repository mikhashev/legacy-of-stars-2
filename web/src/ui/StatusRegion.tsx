/**
 * The status region, top-left (DEMO_PLAN 4.4, GDD 8.1): the year, the generation and its
 * director, three gauges, and the doors to the sheets. Risk, knowledge and research points
 * live on the programme sheet, not here.
 *
 * i18n-keys: nav.*, view.*
 */
import { useState } from "preact/hooks";
import { formatYear, t } from "../i18n/index";
import type { SheetName, Store } from "../store";
import type { ViewState } from "../types";
import type { SceneControls } from "./SceneHost";
import { Person, Rich } from "./text";

/** Below these the programme is close to its end (the engine ends it under 20 and 10). */
const FUNDING_LOW = 25;
const SUPPORT_LOW = 15;

function Gauge({ id, label, value, low }: { id: string; label: string; value: number; low: boolean }) {
  const shown = Math.round(value);
  return (
    <div class="gauge" data-testid={`gauge-${id}`} data-value={value} data-low={low ? "true" : "false"}>
      <span class="gauge-label">{label}</span>
      <span class="gauge-value">
        {shown}
        {low && <span class="gauge-low">{t("status.low")}</span>}
      </span>
      <span class="gauge-track" style={{ "--p": `${Math.min(100, Math.max(0, value))}%` }} />
    </div>
  );
}

function SheetLink({ name, store, testid }: { name: SheetName; store: Store; testid?: string }) {
  const open = store.state.sheet === name;
  return (
    <button
      type="button"
      class="quiet-link"
      data-testid={testid ?? `sheet-open-${name}`}
      aria-expanded={open}
      onClick={() => store.toggleSheet(name)}
    >
      {t(`nav.${name}`)}
    </button>
  );
}

export function StatusRegion({
  view,
  store,
  scene,
  compact,
}: {
  view: ViewState;
  store: Store;
  scene: { current: SceneControls | null };
  compact: boolean;
}) {
  const status = view.status;
  const { selectedSystem, mapScale, reduceEffects } = store.state;
  // In the compact layout the links are a menu behind one button.
  const [menu, setMenu] = useState(false);
  /** A link about the map shows the map. */
  const onMap = (act: () => void): void => {
    if (compact) store.openTab("sky");
    act();
  };
  return (
    <section class="status" data-testid="region-status" data-menu={compact && menu ? "open" : "closed"} aria-label={t("status.region")}>
      <div class="status-year" data-testid="status-year" aria-label={t("status.year", { year: view.year })}>
        {formatYear(view.year)}
      </div>
      <div class="status-who">
        <span class="status-generation" data-testid="status-generation">
          {t("status.generation", { generation: view.generation })}
        </span>
        <span class="status-director">
          {t("status.director")}{" "}
          <span data-testid="status-director" data-name={view.director.name}>
            <Person name={view.director.name} />
          </span>
        </span>
      </div>
      <div class="gauges">
        <Gauge id="funding" label={t(compact ? "status.funding_short" : "status.funding")} value={status.funding} low={status.funding < FUNDING_LOW} />
        <Gauge id="support" label={t("status.support")} value={status.public_support} low={status.public_support < SUPPORT_LOW} />
        <div class="gauge gauge-actions" data-testid="gauge-ap" data-value={status.action_points}>
          <span class="gauge-label">
            <Rich k="status.actions" />
          </span>
          <span
            class="pips"
            role="img"
            aria-label={t("status.actions_left", { left: status.action_points, of: status.max_action_points })}
          >
            {Array.from({ length: status.max_action_points }, (_, index) => (
              <i key={index} class={index < status.action_points ? "pip is-on" : "pip"} />
            ))}
          </span>
        </div>
      </div>
      {compact && (
        <button type="button" class="menu-button" data-testid="menu-open" aria-expanded={menu} aria-label={t(menu ? "nav.menu_close" : "nav.menu")} onClick={() => setMenu(!menu)}>
          <i />
        </button>
      )}
      <nav class="status-nav" aria-label={t("nav.label")} data-fit onClick={() => setMenu(false)}>
        <SheetLink name="technology" store={store} />
        <SheetLink name="journal" store={store} />
        <SheetLink name="programme" store={store} />
        <SheetLink name="stars" store={store} testid="map-list" />
        <SheetLink name="saves" store={store} />
        <SheetLink name="settings" store={store} />
        <SheetLink name="glossary" store={store} />
        <SheetLink name="discoveries" store={store} />
        <SheetLink name="help" store={store} />
        <button type="button" class="quiet-link" data-testid="map-home" onClick={() => onMap(() => scene.current?.home())}>
          {t("view.home")}
        </button>
        <button
          type="button"
          class="quiet-link"
          data-testid="map-focus"
          disabled={!selectedSystem}
          onClick={() => onMap(() => scene.current?.focus(selectedSystem))}
        >
          {t("view.focus")}
        </button>
        <button
          type="button"
          class="quiet-link"
          data-testid="map-solar"
          title={t("view.solar_hint")}
          onClick={() => onMap(() => scene.current?.solar())}
        >
          {t("view.solar")}
        </button>
        <button
          type="button"
          class="quiet-link"
          data-testid="map-scale"
          data-value={mapScale}
          title={t(mapScale === "compressed" ? "view.scale_compressed_hint" : "view.scale_true_hint")}
          onClick={() => onMap(() => store.toggleScale())}
        >
          {t(mapScale === "compressed" ? "view.scale_compressed" : "view.scale_true")}
        </button>
        <button
          type="button"
          class="quiet-link"
          data-testid="map-effects"
          data-value={reduceEffects ? "reduced" : "full"}
          title={t(reduceEffects ? "view.effects_reduced_hint" : "view.effects_full_hint")}
          onClick={() => store.toggleReduceEffects()}
        >
          {t(reduceEffects ? "view.effects_reduced" : "view.effects_full")}
        </button>
      </nav>
    </section>
  );
}
