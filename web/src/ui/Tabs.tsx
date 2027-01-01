/**
 * What only the compact layout has: the tab bar, the strip under the sky that names the
 * selected star, and the way back from the Solar System, which has no key on a phone.
 *
 * i18n-keys: tab.*
 */
import { t } from "../i18n/index";
import { type Store, TABS } from "../store";
import type { ViewState } from "../types";
import type { SceneControls } from "./SceneHost";
import { Rich, Star, distanceParams } from "./text";

export function Tabs({ view, store }: { view: ViewState; store: Store }) {
  return (
    <nav class="tabs" data-testid="tabs" aria-label={t("tab.label")} data-fit>
      {TABS.map((tab) => (
        <button
          key={tab}
          type="button"
          class="tab"
          data-testid={`tab-${tab}`}
          data-alert={tab === "flight" && view.threats.length > 0 ? "true" : "false"}
          aria-current={store.state.tab === tab ? "page" : undefined}
          onClick={() => store.openTab(tab)}
        >
          {t(`tab.${tab}`)}
        </button>
      ))}
    </nav>
  );
}

export function SkyStrip({ view, store, scene }: { view: ViewState; store: Store; scene: { current: SceneControls | null } }) {
  const system = view.systems.find((candidate) => candidate.name === store.state.selectedSystem);
  return (
    <>
      <button type="button" class="act sky-back" data-testid="sky-back" onClick={() => scene.current?.solar()}>
        <span class="act-label">{t("view.stars_back")}</span>
      </button>
      {system && (
        <div class="sky-strip" data-testid="sky-strip" data-system={system.name}>
          <p class="sky-strip-star">
            <Star name={system.name} />
            <span class="facts">
              <Rich k="unit.light_years" params={distanceParams(system.distance)} />
            </span>
          </p>
          <button type="button" class="act" data-testid="sky-strip-open" onClick={() => store.openTab("star")}>
            <span class="act-label">{t("tab.open_star")}</span>
          </button>
        </div>
      )}
    </>
  );
}
