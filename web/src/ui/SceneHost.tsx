/**
 * The sky: the Preact wrapper around `scene/StarMap.ts`. It owns the DOM node the renderer
 * lives in, full-bleed behind the three regions, and feeds the map every `ViewState` the
 * store produces. Nothing here draws a fact; the scene draws what the engine stated.
 */
import { useEffect, useRef, useState } from "preact/hooks";
// `StarMap` pulls in three.js, which nothing before the main screen needs, so it is imported
// for its type only and fetched with a dynamic import() when the sky mounts.
import type { StarMap } from "../scene/StarMap";
import { t } from "../i18n/index";
import type { Store } from "../store";
import type { ViewState } from "../types";

/** What the rest of the interface may ask of the camera. */
export interface SceneControls {
  home(): void;
  focus(name: string | null): void;
  /** Opens the map of the Solar System, or goes back to the stars when it is open. */
  solar(): void;
  /** Back to the stars from whichever system is open. */
  back(): void;
}

export function SceneHost({
  view,
  store,
  controls,
}: {
  view: ViewState;
  store: Store;
  /** Filled in once the scene exists; emptied when it is disposed. */
  controls: { current: SceneControls | null };
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<StarMap | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Flips once the scene chunk has loaded and the map exists; the update effects below wait
  // on it so the first `view` is pushed into the map the moment it is there.
  const [ready, setReady] = useState(false);

  const { selectedSystem, mapScale, reduceEffects, lastEvents, systemAsked } = store.state;

  // One StarMap for the lifetime of the main screen; it owns the WebGL context. A chunk that
  // will not load and a browser without WebGL end the same way: the list of stars opens.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    void (async () => {
      try {
        const { StarMap } = await import("../scene/StarMap");
        if (cancelled) return;
        const map = new StarMap(host, {
          onSelect: (name) => store.selectSystem(name),
          onAutoReduce: () => {
            store.toggleReduceEffects(true);
            store.showToast("toast.effects_reduced", undefined, "note");
          },
        });
        mapRef.current = map;
        controls.current = {
          home: () => map.home(),
          focus: (name) => map.focus(name),
          solar: () => map.zoomTo(map.openedSystem() === null ? "neighbourhood" : "home"),
          back: () => map.returnToStars(),
        };
        setReady(true);
      } catch (cause: unknown) {
        if (cancelled) return;
        setError(cause instanceof Error ? cause.message : String(cause));
        store.openSheet("stars");
      }
    })();
    return () => {
      cancelled = true;
      setReady(false);
      controls.current = null;
      mapRef.current?.dispose();
      mapRef.current = null;
    };
  }, [store, controls]);

  // Every state change the map cares about, in one diffing call. `view.generation` is what
  // starts the glide of scene time; everything animated is a function of it.
  useEffect(() => {
    mapRef.current?.update({
      generation: view.generation,
      systems: view.systems,
      threats: view.threats,
      broadcastRadius: view.status.broadcast_radius,
      genesisWorlds: view.genesis.worlds,
      selected: selectedSystem,
      scale: mapScale,
      reduced: reduceEffects,
      reachLy: view.catalog.reach_ly,
      view,
    });
  }, [ready, view, selectedSystem, mapScale, reduceEffects]);

  // A star's own system, asked for from its dossier or the list. A fresh object per request.
  useEffect(() => {
    if (systemAsked) mapRef.current?.openSystem(systemAsked.star);
  }, [ready, systemAsked]);

  // The flashes for the last action's events, after the state above is in place so every
  // star the events name already has a position. `lastEvents` is a fresh array per
  // `perform()`, so this fires once per action and never replays an old batch.
  useEffect(() => {
    if (lastEvents.length > 0) mapRef.current?.playEvents(lastEvents);
  }, [ready, lastEvents]);

  return (
    <div class="sky" data-scale={mapScale} data-selected={selectedSystem ?? ""}>
      <div class="sky-host star-map-host" ref={hostRef} />
      {error && (
        <p class="sky-error" role="alert">
          {t("sky.failed")} <span data-verbatim>{error}</span>
        </p>
      )}
    </div>
  );
}
