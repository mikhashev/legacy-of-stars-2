/**
 * How the interface puts words on screen (DEMO_PLAN 5.4, 5.7, 5.8).
 *
 * Three kinds of text, and the checks must be able to tell them apart:
 *   - interface and engine text by key: `t()` / `<Rich>`; glossary terms become `<Term>`;
 *   - text shown as written in every language (`data-verbatim`): a director's name, the
 *     player's own letter, a catalogue designation;
 *   - an engine sentence with no reference yet (`data-i18n-fallback`): shown in English so
 *     the game stays playable, and found by the layout check so it cannot stay unnoticed.
 */
import type { ComponentChildren } from "preact";
import { formatNumber, hasKey, starName, t, tRich } from "../i18n/index";
import { referenceKnown, withPeople } from "../engineText";
import { personParts } from "../person";
import type { TextParams } from "../types";
import { Term } from "./Term";

/** A catalogue string with its glossary terms drawn as `<Term>`. */
export function Rich({ k, params }: { k: string; params?: TextParams }) {
  return (
    <>
      {tRich(k, params).map((segment, index) =>
        segment.term === undefined ? (
          segment.text
        ) : (
          <Term key={index} id={segment.term}>
            {segment.text}
          </Term>
        ),
      )}
    </>
  );
}

/** Text shown as written in every language. */
export function Verbatim({ children, class: className }: { children: ComponentChildren; class?: string }) {
  return (
    <span class={className} data-verbatim>
      {children}
    </span>
  );
}

/** A star's name: translated when it is a proper name, as written when it is a designation. */
export function Star({ name, form }: { name: string; form?: string }) {
  const found = starName(name, form);
  return found.verbatim ? <span data-verbatim>{found.text}</span> : <>{found.text}</>;
}

/** A person's name, part by part: in the language where the catalogue has the part. */
export function Person({ name }: { name: string }) {
  return (
    <>
      {personParts(name).map((part, index) => (
        <span key={index}>
          {index > 0 && " "}
          {part.verbatim ? <span data-verbatim>{part.text}</span> : part.text}
        </span>
      ))}
    </>
  );
}

/** The same name as plain text, for a parameter of another string. */
export function starText(name: string, form?: string): string {
  return starName(name, form).text;
}

/**
 * An engine field on screen: by its reference when the catalogue has the string, else the
 * engine's own sentence, marked so the checks can count it.
 */
export function EngineText({
  english,
  textKey,
  params,
  class: className,
}: {
  english: string;
  textKey?: string | undefined;
  params?: TextParams | undefined;
  class?: string;
}) {
  if (referenceKnown(textKey, params)) {
    return (
      <span class={className}>
        <Rich k={textKey} {...(params ? { params: withPeople(params) } : {})} />
      </span>
    );
  }
  if (!english) return null;
  return (
    <span class={className} data-i18n-fallback>
      {english}
    </span>
  );
}

/** "11.9" / «11,9»: one decimal below a hundred light-years, none above. */
export function distanceNumber(distanceLy: number): string {
  return distanceLy >= 100
    ? formatNumber(Math.round(distanceLy), { grouping: true })
    : formatNumber(Math.round(distanceLy * 10) / 10, { digits: 1 });
}

/**
 * The parameters of a distance in words: the number as shown, and what the noun after it
 * must agree with (a fraction takes one form in Russian, a whole number three).
 */
export function distanceParams(distanceLy: number): TextParams {
  const whole = distanceLy >= 100;
  return { distance: distanceNumber(distanceLy), fraction: whole ? "no" : "yes", count: Math.round(distanceLy) };
}

/** The same for a distance that is a whole number of light-years by its nature (a reach, a front). */
export function wholeDistanceParams(distanceLy: number): TextParams {
  const whole = Math.round(distanceLy);
  return { distance: formatNumber(whole, { grouping: true }), fraction: "no", count: whole };
}

/** The first catalogue key of `candidates` that has a string, rendered; else `null`. */
export function firstKey(candidates: readonly string[], params?: TextParams): string | null {
  for (const key of candidates) if (hasKey(key)) return t(key, params);
  return null;
}
