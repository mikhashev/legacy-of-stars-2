/**
 * A glossary term in running text (DEMO_PLAN 5.8): a faint dotted underline, and the
 * explanation one gesture away: on hover, on keyboard focus and on tap. Escape or a second
 * tap puts it away. A term whose glossary entry does not exist is drawn as plain text, so a
 * string can be written before its entry lands.
 */
import type { ComponentChildren } from "preact";
import { useId, useLayoutEffect, useRef, useState } from "preact/hooks";
import { glossaryEntry, t } from "../i18n/index";

export function Term({ id, children }: { id: string; children: ComponentChildren }) {
  const entry = glossaryEntry(id);
  const [pinned, setPinned] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const anchor = useRef<HTMLButtonElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const tipId = useId();
  const open = pinned || hovered;

  // The explanation is placed against the window, not the column the term sits in: a
  // scrolling dossier would clip it, and a term at the right edge would push it off screen.
  useLayoutEffect(() => {
    if (!open || !anchor.current || !tip.current) return;
    const rect = anchor.current.getBoundingClientRect();
    const box = tip.current.getBoundingClientRect();
    const margin = 8;
    const left = Math.max(margin, Math.min(rect.left, window.innerWidth - box.width - margin));
    const below = rect.bottom + margin;
    const top = below + box.height + margin > window.innerHeight ? Math.max(margin, rect.top - box.height - margin) : below;
    setPlace((was) => (was && was.left === left && was.top === top ? was : { left, top }));
  }, [open]);

  if (!entry) return <>{children}</>;

  return (
    <span class="term-wrap" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
      <button
        type="button"
        ref={anchor}
        class="term"
        data-term={id}
        aria-describedby={open ? tipId : undefined}
        aria-expanded={open}
        onClick={(event) => {
          // A term inside a button row must not press the row.
          event.stopPropagation();
          setPinned((was) => !was);
        }}
        onFocus={() => setHovered(true)}
        onBlur={() => {
          setHovered(false);
          setPinned(false);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) {
            event.stopPropagation();
            setPinned(false);
            setHovered(false);
          }
        }}
      >
        {children}
      </button>
      {open && (
        <span
          class="term-tip"
          role="tooltip"
          id={tipId}
          ref={tip}
          style={place ? { left: `${place.left}px`, top: `${place.top}px` } : { visibility: "hidden" }}
        >
          <span class="term-tip-title">{t(entry.title)}</span>
          <span class="term-tip-text">{t(entry.text)}</span>
        </span>
      )}
    </span>
  );
}
