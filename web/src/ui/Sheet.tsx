/** The frame every sheet stands in (GDD 8.3), and the titled part of one. */
import type { ComponentChildren } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { t } from "../i18n/index";
import type { SheetName, Store } from "../store";

export function Sheet({
  name,
  store,
  closeTestid,
  children,
}: {
  name: SheetName;
  store: Store;
  closeTestid?: string;
  children: ComponentChildren;
}) {
  const panel = useRef<HTMLElement>(null);
  // Keyboard focus moves into the sheet when it opens, so Tab walks its controls first.
  useEffect(() => {
    panel.current?.focus();
  }, []);
  const title = t(`sheet.${name}.title`);
  return (
    <aside class="sheet" data-testid={`sheet-${name}`} role="dialog" aria-label={title} tabIndex={-1} ref={panel}>
      <header class="sheet-head">
        <h2 class="sheet-title">{title}</h2>
        <button type="button" class="quiet-link" data-testid={closeTestid ?? "sheet-close"} onClick={() => store.closeSheet()}>
          {t("sheet.close")}
        </button>
      </header>
      <div class="sheet-body" data-fit>
        {children}
      </div>
    </aside>
  );
}

export function Part({ title, children }: { title: string; children: ComponentChildren }) {
  return (
    <section class="sheet-part">
      <h3 class="section-label">{title}</h3>
      {children}
    </section>
  );
}
