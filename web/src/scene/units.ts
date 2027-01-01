/**
 * Unit symbols in the map's captions. The captions are set in capitals, and a symbol must not
 * be: "ly", "c" and "AU" are written one way in science, and "LY" or "C" (a coulomb) is
 * another thing. The symbol after a number is put in an element of its own, which the
 * stylesheet leaves in the case it was written in.
 */

/** The symbols of `strings.<lang>.ts`, each right after a number. */
const SYMBOL = /(?<=\d[ \u00a0\u202f])(?:ly|AU|min|s|h|c|св\. (?:года|годах|годе|год|лет)|а\. е\.|мин|с|ч)(?![\p{L}])/gu;

export interface Run {
  text: string;
  unit: boolean;
}

/** A caption's text cut into runs, its unit symbols apart. */
export function unitRuns(text: string): Run[] {
  const runs: Run[] = [];
  let from = 0;
  for (const match of text.matchAll(SYMBOL)) {
    if (match.index > from) runs.push({ text: text.slice(from, match.index), unit: false });
    runs.push({ text: match[0], unit: true });
    from = match.index + match[0].length;
  }
  if (from < text.length) runs.push({ text: text.slice(from), unit: false });
  return runs;
}

/** Writes a caption's line, its unit symbols in `.scene-unit`. */
export function writeWithUnits(el: HTMLElement, text: string): void {
  el.textContent = "";
  for (const run of unitRuns(text)) {
    if (!run.unit) {
      el.append(run.text);
      continue;
    }
    const symbol = document.createElement("span");
    symbol.className = "scene-unit";
    symbol.textContent = run.text;
    el.append(symbol);
  }
}
