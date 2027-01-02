/**
 * A glossary term in running text (DEMO_PLAN 5.8): a faint dotted underline, and the
 * explanation one gesture away: on hover, on keyboard focus and on tap. Escape, a second tap,
 * a tap anywhere else or scrolling puts it away. Only a mouse hovers: a phone reports a tap as
 * a hover and a focus too, and never says when they end. A term whose glossary entry does not exist is drawn as plain text, so a
 * string can be written before its entry lands.
 */
import type { ComponentChildren } from "preact";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "preact/hooks";
import { glossaryEntry, t } from "../i18n/index";

export function Term({ id, children }: { id: string; children: ComponentChildren }) {
  const entry = glossaryEntry(id);
  const [pinned, setPinned] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const anchor = useRef<HTMLButtonElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  /** Between a press and its click: the focus that comes with a press is not the keyboard's. */
  const pressing = useRef(false);
  const tipId = useId();
  const open = pinned || hovered;
  const close = (): void => {
    setPinned(false);
    setHovered(false);
  };

  useEffect(() => {
    if (!pinned) return;
    const outside = (event: Event): void => {
      const target = event.target as Node | null;
      if (!anchor.current?.contains(target) && !tip.current?.contains(target)) close();
    };
    // Placed against the window, the explanation would stay behind when its word moves.
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("scroll", close, true);
    };
  }, [pinned]);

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
    <span
      class="term-wrap"
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") setHovered(true);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse") setHovered(false);
      }}
    >
      <button
        type="button"
        ref={anchor}
        class="term"
        data-term={id}
        aria-describedby={open ? tipId : undefined}
        aria-expanded={open}
        onPointerDown={() => {
          pressing.current = true;
        }}
        onPointerCancel={() => {
          pressing.current = false;
        }}
        onClick={(event) => {
          // A term inside a button row must not press the row.
          event.stopPropagation();
          pressing.current = false;
          if (pinned) close();
          else setPinned(true);
        }}
        onFocus={() => {
          if (!pressing.current) setHovered(true);
        }}
        onBlur={() => {
          pressing.current = false;
          close();
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) {
            event.stopPropagation();
            close();
          }
        }}
      >
        {children}
      </button>
      {open && (
        <span
          class={pinned ? "term-tip is-pinned" : "term-tip"}
          role="tooltip"
          id={tipId}
          ref={tip}
          // A tap on the explanation closes it, and does not reach what lies under it.
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            event.stopPropagation();
            close();
          }}
          style={place ? { left: `${place.left}px`, top: `${place.top}px` } : { visibility: "hidden" }}
        >
          <span class="term-tip-title">{t(entry.title)}</span>
          <span class="term-tip-text">{t(entry.text)}</span>
        </span>
      )}
    </span>
  );
}
