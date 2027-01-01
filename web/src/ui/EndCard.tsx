/**
 * The end card of the demo slice, "Still in flight" (DEMO_PLAN 3.3). Shown when
 * `demo.ended` turns true. Every date is read from `demo.still_in_flight`, oldest first:
 * what the twelve directors started and nobody of theirs will see arrive.
 */
import { useEffect, useRef } from "preact/hooks";
import { formatYear, t } from "../i18n/index";
import { exportSave } from "../saves";
import type { Store } from "../store";
import type { DemoInfo, StillInFlightItem, StillInFlightKind, TextParams, ViewState } from "../types";
import { yearOfGeneration } from "./ribbonModel";
import { Rich } from "./text";

const ITEM_KEYS: Record<StillInFlightKind, string> = {
  message: "ribbon.message",
  reply_window: "ribbon.reply_window",
  all_clear: "end.all_clear",
  fleet: "ribbon.fleet",
  ark: "ribbon.ark",
  wow_reply: "ribbon.wow",
};

/**
 * The year the letter behind an all-clear was sent: the letter to that star whose own
 * all-clear year this is. Two letters to one star have two all-clears, and without the
 * year the two lines would read as one line printed twice.
 */
function letterYear(view: ViewState, item: StillInFlightItem): number | null {
  const letters = view.systems.find((system) => system.name === item.system)?.messages_sent ?? [];
  const letter = letters.find((message) => message.all_clear_year === item.year);
  return letter ? yearOfGeneration(view, letter.generation) : null;
}

function itemText(view: ViewState, item: StillInFlightItem): { key: string; params: TextParams } {
  if (item.kind === "all_clear") {
    const sent = letterYear(view, item);
    return sent === null
      ? { key: "end.all_clear_undated", params: { star: item.system } }
      : { key: "end.all_clear", params: { star: item.system, sent } };
  }
  return { key: ITEM_KEYS[item.kind], params: { star: item.system } };
}

export function EndCard({ view, demo, store }: { view: ViewState; demo: DemoInfo; store: Store }) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.focus();
  }, []);
  const items = [...demo.still_in_flight].sort((a, b) => a.year - b.year);

  const keep = async (): Promise<void> => {
    const label = t("end.save_label", { year: view.year });
    await store.manualSave(label);
    try {
      exportSave(await store.exportSave(), "legacy-of-stars-first-300-years.json");
    } catch (error) {
      store.showToast("toast.export_failed", { reason: error instanceof Error ? error.message : String(error) });
    }
  };

  return (
    <div class="scene-backdrop is-end">
      <div class="scene end-card" role="dialog" aria-modal="true" data-testid="end-card" tabIndex={-1} ref={panel}>
        <p class="eyebrow">{t("end.eyebrow", { year: view.year })}</p>
        <h2 class="end-title">{t("end.title")}</h2>
        <p class="asof">{t("end.lead", { generations: demo.last_generation })}</p>
        {items.length === 0 ? (
          <p class="scene-text">{t("end.nothing")}</p>
        ) : (
          <ol class="log end-list">
            {items.map((item, index) => {
              const text = itemText(view, item);
              return (
                <li key={index} class="log-row" data-testid="end-card-item" data-kind={item.kind} data-year={item.year} data-tone={item.kind === "fleet" ? "threat" : "ours"}>
                  <time>{formatYear(item.year)}</time>
                  <span class="log-body">
                    <Rich k={text.key} params={text.params} />
                  </span>
                </li>
              );
            })}
          </ol>
        )}
        <p class="scene-text">
          {t("end.directors", {
            generations: demo.last_generation,
            contacts: view.contacts,
            stars: view.catalog.known,
            messages: view.stats["messages_sent"] ?? 0,
            // The engine counts letters from the first director's term on; the 1977 reply is apart.
            wow: view.wow.replied ? "yes" : "no",
          })}
        </p>
        <p class="title-assumption" data-testid="assumption">
          <Rich k="assumption.line" />
        </p>
        <p class="end-follow" data-testid="end-card-follow">
          {t("end.follow")}
        </p>
        <div class="scene-actions">
          <button type="button" class="act is-recommended" data-testid="end-card-keep" onClick={() => void keep()}>
            <span class="act-label">{t("end.keep")}</span>
          </button>
          <button type="button" class="act" data-testid="end-card-title" onClick={() => store.backToStart()}>
            <span class="act-label">{t("end.to_title")}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
