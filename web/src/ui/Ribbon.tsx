/**
 * The Light Ribbon region, bottom (DEMO_PLAN 4.4): an axis of years, eight handovers ahead,
 * with everything in flight and every date on which something could arrive. The model is
 * `ribbonModel(view)`; this file only places it and keeps two captions from overlapping.
 *
 * i18n-keys: ribbon.*
 */
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { formatYear, getLang, t } from "../i18n/index";
import type { Store } from "../store";
import type { ViewState } from "../types";
import { KIND_PRIORITY, type RibbonItem, ribbonModel, ribbonPosition, visibleCaptions } from "./ribbonModel";
import { Rich } from "./text";

/** An item this far along the axis anchors its caption by the right edge (tokens.css). */
const FLIP_FROM = 0.7;
/** Clear space kept between two captions, in reference pixels at 1080p. */
const CAPTION_GAP = 18;

function captionKey(item: RibbonItem): string {
  return `ribbon.${item.kind.replace("-", "_")}`;
}

function caption(item: RibbonItem): string {
  return t(captionKey(item), { star: item.system, ...(item.sentYear !== undefined ? { sent: item.sentYear } : {}) });
}

export function Ribbon({ view, store }: { view: ViewState; store: Store }) {
  const model = ribbonModel(view);
  const selected = store.state.selectedSystem;
  const track = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<boolean[]>([]);
  const lang = getLang();
  const signature = model.items.map((item) => `${item.kind}:${item.system}:${item.year}`).join("|");

  // Captions are measured as drawn, then the lower-priority one of any overlapping pair is
  // folded down to its mark. Measured again when the items, the language, the selection or
  // the size of the ribbon change.
  useLayoutEffect(() => {
    const host = track.current;
    if (!host) return;
    const measure = (): void => {
      const width = host.clientWidth;
      const unit = window.innerHeight / 1080;
      const boxes = [...host.querySelectorAll<HTMLElement>(".ribbon-item")].map((node, index) => {
        const item = model.items[index];
        const cap = node.querySelector<HTMLElement>(".ribbon-cap");
        const capWidth = cap?.offsetWidth ?? 0;
        const at = item ? ribbonPosition(model, item.year) * width : 0;
        const flipped = node.dataset["flip"] === "true";
        return {
          left: flipped ? at - capWidth : at,
          width: capWidth,
          priority: item ? KIND_PRIORITY[item.kind] + (item.system === selected ? 10 : 0) : 0,
        };
      });
      const next = visibleCaptions(boxes, CAPTION_GAP * unit);
      setShown((was) => (was.length === next.length && was.every((value, index) => value === next[index]) ? was : next));
    };
    measure();
    // Fonts arriving late change every width.
    void document.fonts?.ready.then(measure);
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    return () => observer.disconnect();
  }, [signature, lang, selected]);

  return (
    <section class="ribbon" data-testid="region-ribbon" aria-label={t("ribbon.region")} data-fit>
      <div class="ribbon-title">
        <span>{t("ribbon.title")}</span>
        <em>{t("ribbon.subtitle")}</em>
      </div>
      <div class="ribbon-track" ref={track}>
        {model.ticks.map((year, index) => (
          <div
            key={year}
            class={index === 0 ? "ribbon-tick is-now" : index === model.ticks.length - 1 ? "ribbon-tick is-last" : "ribbon-tick"}
            style={{ left: `${(index / (model.ticks.length - 1)) * 100}%` }}
          >
            <i />
            <span>{formatYear(year)}</span>
          </div>
        ))}
        {model.windows.map((open, index) => (
          <div
            key={`${open.system}-${index}`}
            class="ribbon-bar"
            data-system={open.system}
            style={{ left: "0%", width: `${ribbonPosition(model, open.untilYear) * 100}%` }}
          />
        ))}
        {model.items.map((item, index) => {
          const at = ribbonPosition(model, item.year);
          return (
            <button
              key={`${item.kind}-${item.system}-${item.year}-${index}`}
              type="button"
              class="ribbon-item"
              data-testid="ribbon-item"
              data-kind={item.kind}
              data-system={item.system}
              data-year={item.year}
              data-flip={at > FLIP_FROM ? "true" : "false"}
              data-beyond={item.beyond ? "true" : "false"}
              data-folded={shown[index] === false ? "true" : "false"}
              data-selected={item.system === selected ? "true" : "false"}
              style={{ left: `${at * 100}%` }}
              onClick={() => store.selectSystem(item.system)}
            >
              <i class="ribbon-mark" />
              <span class="ribbon-cap">
                <b>{formatYear(item.year)}</b>
                <span>{caption(item)}</span>
              </span>
            </button>
          );
        })}
      </div>
      {model.items.length === 0 && model.windows.length === 0 && (
        <p class="ribbon-empty">
          <Rich k="ribbon.empty" />
        </p>
      )}
      {model.beyond.length > 0 && (
        <p class="ribbon-beyond">{t("ribbon.beyond", { count: model.beyond.length, year: model.beyond[0]?.year ?? model.to })}</p>
      )}
    </section>
  );
}
