/**
 * Languages (DEMO_PLAN 5.7 and 5.8): `t()` turns a catalogue key and parameters into text in
 * the current language, `tRich()` into segments that keep the glossary terms apart.
 *
 * Where the strings live, one table per language, merged here at build time:
 *   data/i18n/<lang>.json             the catalogue the engine's keys point into (WP-L)
 *   data/templates/<name>.<lang>.json bank texts, a flat map from `template_id` to text (WP-L)
 *   web/src/i18n/ui.<lang>.ts         interface-only strings (WP-U)
 *   web/src/<layer>/strings.<lang>.ts strings a layer draws itself, e.g. scene captions
 * A key lives in exactly one of them. `tools/i18n/check.py` (L1) reads the same files.
 *
 * The message format, parsed by `parseMessage` below:
 *   {name}                      a parameter, shown as it is (numbers in the language's format)
 *   {n, number} {n, number, 1}  a number with digit grouping; the style is a fixed number of decimals
 *   {n, plural, one {..} few {..} many {..} other {..}}   `#` is the number; `=0 {..}` matches exactly
 *   {x, select, a {..} b {..} other {..}}
 *   {s, star} {s, star, gen}    a star name: its catalogue key `star.<slug>` if it has one, else as
 *                               written; the style is a grammatical form, `star.<slug>.gen`, used when
 *                               the language has it and the plain name when it does not
 *   {y, year}                   a year; zero and below are written as BC
 *   {id, key, prefix.}          the catalogue string `prefix.<id>` (a technology name, a stage)
 *   {items, list}               a list joined the language's way ("a, b and c")
 *   [[term_id|shown text]]      a glossary term (5.8); the shown text may hold parameters
 * Braces and `[[ ]]` are always syntax: there is no escape, and no catalogue string needs one.
 *
 * Plural categories, numbers and lists come from the browser's own `Intl`, so there is no
 * dependency. A parameter value is never parsed: a player's letter that contains `{` or `[[`
 * is shown as written.
 */
import glossaryData from "../../../data/i18n/glossary.json";
import { debugParams } from "../debug";
import type { TextParam, TextParams, TextRef } from "../types";

/* ---------------------------------------------------------------- the message format */

export type MessageNode =
  | { type: "text"; value: string }
  | { type: "arg"; name: string; format: string | null; style: string | null }
  | { type: "plural" | "select"; name: string; cases: Record<string, MessageNode[]> }
  | { type: "pound" }
  | { type: "term"; id: string; children: MessageNode[] };

export class MessageSyntaxError extends Error {}

const BRANCHING = new Set(["plural", "select"]);

export function parseMessage(source: string): MessageNode[] {
  let at = 0;

  const fail = (what: string): never => {
    throw new MessageSyntaxError(`${what} at ${at} in "${source}"`);
  };

  const skipSpace = (): void => {
    while (at < source.length && /\s/.test(source[at] ?? "")) at += 1;
  };

  /** Reads up to (not including) the first of `stops`, and fails at the end of the string. */
  const readUntil = (stops: string): string => {
    const start = at;
    while (at < source.length && !stops.includes(source[at] ?? "")) at += 1;
    if (at >= source.length) fail(`expected one of "${stops}"`);
    return source.slice(start, at);
  };

  const argument = (): MessageNode => {
    at += 1; // {
    const name = readUntil(",}").trim();
    if (!name) fail("a parameter has no name");
    if (source[at] === "}") {
      at += 1;
      return { type: "arg", name, format: null, style: null };
    }
    at += 1; // ,
    const format = readUntil(",}").trim();
    if (BRANCHING.has(format)) {
      if (source[at] !== ",") fail(`${format} needs its cases`);
      at += 1;
      const cases: Record<string, MessageNode[]> = {};
      for (;;) {
        skipSpace();
        if (at >= source.length) fail('expected "}"');
        if (source[at] === "}") break;
        const start = at;
        while (at < source.length && !/[\s{}]/.test(source[at] ?? "")) at += 1;
        const selector = source.slice(start, at);
        skipSpace();
        if (!selector || source[at] !== "{") fail("expected a case such as other {...}");
        at += 1;
        cases[selector] = nodes("}", format === "plural");
        at += 1; // }
      }
      at += 1; // }
      if (!cases["other"]) fail(`${format} of {${name}} has no "other" case`);
      return { type: format as "plural" | "select", name, cases };
    }
    let style: string | null = null;
    if (source[at] === ",") {
      at += 1;
      style = readUntil("}").trim();
    }
    at += 1; // }
    return { type: "arg", name, format, style };
  };

  const term = (inPlural: boolean): MessageNode => {
    at += 2; // [[
    const id = readUntil("|]").trim();
    if (source[at] !== "|" || !id) fail("a term is written [[id|shown text]]");
    at += 1;
    const children = nodes("]]", inPlural);
    at += 2; // ]]
    return { type: "term", id, children };
  };

  function nodes(until: "}" | "]]" | null, inPlural: boolean): MessageNode[] {
    const out: MessageNode[] = [];
    let text = "";
    const flush = (): void => {
      if (text) out.push({ type: "text", value: text });
      text = "";
    };
    for (;;) {
      if (at >= source.length) {
        if (until !== null) fail(`expected "${until}"`);
        break;
      }
      if (until !== null && source.startsWith(until, at)) break;
      const char = source[at] ?? "";
      if (char === "{") {
        flush();
        out.push(argument());
      } else if (char === "}") {
        fail('unexpected "}"');
      } else if (source.startsWith("[[", at)) {
        flush();
        out.push(term(inPlural));
      } else if (char === "#" && inPlural) {
        flush();
        out.push({ type: "pound" });
        at += 1;
      } else {
        text += char;
        at += 1;
      }
    }
    flush();
    return out;
  }

  return nodes(null, false);
}

/** Every parameter name a message reads, at any depth. */
export function parameterNames(message: MessageNode[], into: Set<string> = new Set()): Set<string> {
  for (const node of message) {
    if (node.type === "arg") into.add(node.name);
    else if (node.type === "plural" || node.type === "select") {
      into.add(node.name);
      for (const branch of Object.values(node.cases)) parameterNames(branch, into);
    } else if (node.type === "term") parameterNames(node.children, into);
  }
  return into;
}

/* ---------------------------------------------------------------- languages */

/** The languages a player can choose. Adding one is a catalogue per table plus a line here. */
export const LANGUAGES = ["en", "ru"] as const;
export type Lang = (typeof LANGUAGES)[number];
/** `xx` is the pseudo-locale: English, each string wrapped in ⟦ ⟧ and about a third longer. */
export type Locale = Lang | "xx";

export const DEFAULT_LANG: Lang = "en";
/** Where the player's choice is remembered. */
export const LANG_STORAGE_KEY = "los.lang";

export type Catalogue = Readonly<Record<string, string>>;

function isLang(value: unknown): value is Lang {
  return (LANGUAGES as readonly unknown[]).includes(value);
}

/** The browser's first preferred language that we have, else English (DEMO_PLAN section 2). */
export function pickLanguage(preferred: readonly string[]): Lang {
  for (const tag of preferred) {
    const base = tag.toLowerCase().split("-")[0];
    if (isLang(base)) return base;
  }
  return DEFAULT_LANG;
}

function savedLang(): Lang | null {
  try {
    const saved = typeof localStorage === "undefined" ? null : localStorage.getItem(LANG_STORAGE_KEY);
    return isLang(saved) ? saved : null;
  } catch {
    // Private mode or storage disabled: the browser's language decides.
    return null;
  }
}

function browserLanguages(): readonly string[] {
  if (typeof navigator === "undefined") return [];
  return navigator.languages?.length ? navigator.languages : [navigator.language];
}

/** `lang=` in the URL first, then the saved setting, then the browser. */
function initialLocale(): Locale {
  return debugParams.lang ?? savedLang() ?? pickLanguage(browserLanguages());
}

/* ---------------------------------------------------------------- catalogues */

const tableModules = import.meta.glob<Record<string, string>>(
  [
    "../../../data/i18n/??.json",
    "../../../data/templates/*.??.json",
    "./ui.??.ts",
    "../*/strings.??.ts",
  ],
  { eager: true, import: "default" },
);

function buildCatalogues(): Record<Lang, Record<string, string>> {
  const built = Object.fromEntries(LANGUAGES.map((lang) => [lang, {}])) as Record<Lang, Record<string, string>>;
  for (const [path, table] of Object.entries(tableModules)) {
    const lang = /[/.]([a-z]{2})\.(?:json|ts)$/.exec(path)?.[1];
    if (!isLang(lang)) continue;
    for (const [key, value] of Object.entries(table)) {
      if (typeof value !== "string") {
        console.error(`i18n: "${key}" in ${path} is not a string; a table is one flat map of strings`);
        continue;
      }
      if (key in built[lang]) console.error(`i18n: "${key}" is defined twice for ${lang} (second: ${path})`);
      built[lang][key] = value;
    }
  }
  return built;
}

const catalogues = buildCatalogues();

export interface GlossaryEntry {
  id: string;
  /** Every spelling of the term in each language, for the glossary search and check L5. */
  forms: Record<Lang, string[]>;
  /** Catalogue keys: `t(entry.title)`, `t(entry.text)`. */
  title: string;
  text: string;
}

const glossary: readonly GlossaryEntry[] = glossaryData as GlossaryEntry[];

/** Every glossary entry, in file order (data/i18n/glossary.json). */
export function glossaryEntries(): readonly GlossaryEntry[] {
  return glossary;
}

export function glossaryEntry(id: string): GlossaryEntry | undefined {
  return glossary.find((entry) => entry.id === id);
}

/* ---------------------------------------------------------------- the translator */

/** One run of text; `term` is set when it is a glossary term to be drawn as `<Term>`. */
export interface TextSegment {
  text: string;
  term?: string;
}

export interface Translator {
  readonly locale: Locale;
  t(key: string, params?: TextParams): string;
  tRich(key: string, params?: TextParams): TextSegment[];
  has(key: string): boolean;
  formatNumber(value: number, options?: NumberOptions): string;
  formatYear(year: number): string;
  formatList(items: readonly string[]): string;
  pluralCategory(value: number): Intl.LDMLPluralRule;
  /** `form` is a grammatical form the catalogue may hold as `star.<slug>.<form>`. */
  starName(name: string, form?: string): StarName;
}

export interface NumberOptions {
  /** Exactly this many decimals; without it, up to three and no trailing zeros. */
  digits?: number;
  /** Digit grouping ("1,800", «1 800»). Off by default, so a year is never "1,977". */
  grouping?: boolean;
}

export interface StarName {
  text: string;
  /** True when the name has no catalogue key and is shown as written (`data-verbatim`). */
  verbatim: boolean;
}

/** The catalogue key of a proper star name: "Tau Ceti" -> `star.tau_ceti`. */
export function starKey(name: string): string {
  const slug = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return `star.${slug}`;
}

/** The key the engine's `textkeys.join` uses: its parts, rendered, joined by `sep`. */
export const JOIN_KEY = "text.join";

/** About a third longer, in short runs so a wrapping container can still wrap. */
function pseudoPadding(length: number): string {
  const wanted = Math.ceil(length / 3);
  return " ~~~~".repeat(Math.ceil(wanted / 5)).slice(0, wanted).trimEnd();
}

/** The pseudo-locale's wrapping; exported so a test can state what `lang=xx` must look like. */
export function pseudo(text: string): string {
  return `⟦${text}${pseudoPadding(text.length)}⟧`;
}

/**
 * A translator over explicit tables. The app uses the one bound to the current language
 * (`t`, `tRich` and the format functions below); tests build their own.
 */
export function createTranslator(
  locale: Locale,
  tables: Readonly<Record<string, Catalogue | undefined>>,
  onMissing: (key: string, lang: Lang) => void = () => {},
): Translator {
  const lang: Lang = locale === "xx" ? DEFAULT_LANG : locale;
  const table: Catalogue = tables[lang] ?? {};
  const fallback: Catalogue = tables[DEFAULT_LANG] ?? {};
  const parsed = new Map<string, MessageNode[]>();
  const plurals = new Intl.PluralRules(lang);
  const numbers = new Map<string, Intl.NumberFormat>();
  const lists = new Intl.ListFormat(lang, { style: "long", type: "conjunction" });

  const lookup = (key: string): string | undefined => {
    const own = table[key];
    if (own !== undefined) return own;
    const other = fallback[key];
    onMissing(key, lang);
    return other;
  };

  const message = (key: string): MessageNode[] | undefined => {
    const cached = parsed.get(key);
    if (cached) return cached;
    const source = lookup(key);
    if (source === undefined) return undefined;
    const nodes = parseMessage(source);
    parsed.set(key, nodes);
    return nodes;
  };

  const formatNumber = (value: number, options: NumberOptions = {}): string => {
    const id = `${options.digits ?? "-"}${options.grouping ? "g" : ""}`;
    let formatter = numbers.get(id);
    if (!formatter) {
      formatter = new Intl.NumberFormat(lang, {
        useGrouping: options.grouping === true,
        minimumFractionDigits: options.digits ?? 0,
        maximumFractionDigits: options.digits ?? 3,
      });
      numbers.set(id, formatter);
    }
    return formatter.format(value);
  };

  const formatYear = (year: number): string => {
    const whole = Math.round(year);
    // The astronomical convention the engine uses: year 0 is 1 BC, year -1 is 2 BC.
    return whole > 0 ? String(whole) : plain("format.year_bc", { year: 1 - whole });
  };

  const starName = (name: string, form?: string | null): StarName => {
    const base = starKey(name);
    for (const key of form ? [`${base}.${form}`, base] : [base]) {
      // The form is optional per language: a language without it uses the plain name.
      if (table[key] !== undefined || (key === base && fallback[key] !== undefined)) {
        return { text: plain(key), verbatim: false };
      }
    }
    return { text: name, verbatim: true };
  };

  const value = (param: TextParam | undefined, name: string): string => {
    if (param === undefined) return `{${name}}`;
    if (param === null) return "";
    if (typeof param === "number") return formatNumber(param);
    if (typeof param === "string") return param;
    if (typeof param === "boolean") return String(param);
    if (Array.isArray(param)) return param.map((item) => value(item, name)).join(", ");
    return plain(param.key, param.params);
  };

  const argument = (node: Extract<MessageNode, { type: "arg" }>, params: TextParams): string => {
    const param = params[node.name];
    if (param === undefined || node.format === null) return value(param, node.name);
    switch (node.format) {
      case "number":
        return typeof param === "number"
          ? formatNumber(param, { grouping: true, ...(node.style ? { digits: Number(node.style) } : {}) })
          : value(param, node.name);
      case "year":
        return typeof param === "number" ? formatYear(param) : value(param, node.name);
      case "star":
        return typeof param === "string" ? starName(param, node.style).text : value(param, node.name);
      case "key": {
        const key = `${node.style ?? ""}${value(param, node.name)}`;
        return table[key] === undefined && fallback[key] === undefined ? value(param, node.name) : plain(key);
      }
      case "list":
        return Array.isArray(param) ? lists.format(param.map((item) => value(item, node.name))) : value(param, node.name);
      default:
        return value(param, node.name);
    }
  };

  /** `pound` is the number a `#` stands for inside the nearest plural. */
  const render = (nodes: MessageNode[], params: TextParams, pound: string, out: TextSegment[], term?: string): void => {
    const push = (text: string): void => {
      if (!text) return;
      const last = out[out.length - 1];
      if (last && last.term === term) last.text += text;
      else out.push(term === undefined ? { text } : { text, term });
    };
    for (const node of nodes) {
      if (node.type === "text") push(node.value);
      else if (node.type === "pound") push(pound);
      else if (node.type === "arg") push(argument(node, params));
      else if (node.type === "term") render(node.children, params, pound, out, term ?? node.id);
      else {
        const param = params[node.name];
        let branch: MessageNode[] | undefined;
        let number = pound;
        if (node.type === "plural") {
          const count = typeof param === "number" ? param : Number(param);
          number = formatNumber(count);
          branch = node.cases[`=${count}`] ?? node.cases[plurals.select(count)];
        } else {
          branch = node.cases[String(param)];
        }
        render(branch ?? node.cases["other"] ?? [], params, number, out, term);
      }
    }
  };

  const segments = (key: string, params: TextParams = {}): TextSegment[] => {
    if (key === JOIN_KEY) {
      const parts = Array.isArray(params["parts"]) ? params["parts"] : [];
      const sep = typeof params["sep"] === "string" ? params["sep"] : "\n";
      return [{ text: parts.map((part) => value(part, "parts")).join(sep) }];
    }
    const nodes = message(key);
    // A key with no string in any language is shown as the key: visible, and never empty.
    if (!nodes) return [{ text: key }];
    const out: TextSegment[] = [];
    render(nodes, params, "", out);
    return out;
  };

  function plain(key: string, params?: TextParams): string {
    return segments(key, params).map((segment) => segment.text).join("");
  }

  const wrap = locale === "xx" ? pseudo : (text: string): string => text;

  return {
    locale,
    t: (key, params) => wrap(plain(key, params)),
    // Each segment is its own text node on screen, so the pseudo-locale wraps each one.
    tRich: (key, params) => segments(key, params).map((segment) => ({ ...segment, text: wrap(segment.text) })),
    has: (key) => key === JOIN_KEY || table[key] !== undefined || fallback[key] !== undefined,
    formatNumber,
    formatYear: (year) => (Math.round(year) > 0 ? formatYear(year) : wrap(formatYear(year))),
    formatList: (items) => lists.format(items),
    pluralCategory: (count) => plurals.select(count),
    starName: (name, form) => {
      const found = starName(name, form);
      return found.verbatim ? found : { text: wrap(found.text), verbatim: false };
    },
  };
}

/* ---------------------------------------------------------------- the current language */

const reportedMissing = new Set<string>();

function reportMissing(key: string, lang: Lang): void {
  const id = `${lang}:${key}`;
  if (reportedMissing.has(id)) return;
  reportedMissing.add(id);
  // An error on purpose: with the debug hooks on it lands in `__los.errors`, which fails a shot.
  console.error(`i18n: no "${lang}" string for "${key}"`);
}

let current: Translator = createTranslator(initialLocale(), catalogues, reportMissing);
const langListeners = new Set<(locale: Locale) => void>();

function applyToDocument(locale: Locale): void {
  if (typeof document === "undefined") return;
  // tokens.css switches its per-language type tokens on this attribute.
  document.documentElement.lang = locale === "xx" ? DEFAULT_LANG : locale;
}

applyToDocument(current.locale);

/** The language in force: `en`, `ru`, or `xx` for the pseudo-locale. */
export function getLang(): Locale {
  return current.locale;
}

/**
 * Switches the language at once, without a reload, and tells every `onLangChange` listener.
 * The choice is remembered unless `persist` is false; the pseudo-locale is never remembered.
 */
export function setLang(locale: Locale, options: { persist?: boolean } = {}): void {
  if (locale !== "xx" && options.persist !== false) {
    try {
      localStorage.setItem(LANG_STORAGE_KEY, locale);
    } catch {
      // The switch still works for this session; it just is not remembered.
    }
  }
  if (locale === current.locale) return;
  current = createTranslator(locale, catalogues, reportMissing);
  applyToDocument(locale);
  for (const listener of [...langListeners]) listener(locale);
}

/** Calls `listener` after every language change; the returned function unsubscribes. */
export function onLangChange(listener: (locale: Locale) => void): () => void {
  langListeners.add(listener);
  return () => {
    langListeners.delete(listener);
  };
}

/** Plain text for a key: glossary markup is reduced to its shown text. */
export function t(key: string, params?: TextParams): string {
  return current.t(key, params);
}

/** The same text as segments, so the interface can draw each glossary term as a `<Term>`. */
export function tRich(key: string, params?: TextParams): TextSegment[] {
  return current.tRich(key, params);
}

/** Renders an engine reference (`{key, params}`), or `null` when there is none to render. */
export function tRef(ref: TextRef | null | undefined): string | null {
  if (!ref) return null;
  if (!current.has(ref.key)) {
    // The caller falls back to the engine's English inside `data-i18n-fallback`, which the
    // layout check then finds; the missing key is reported so it is not a silent fallback.
    reportMissing(ref.key, current.locale === "xx" ? DEFAULT_LANG : current.locale);
    return null;
  }
  return current.t(ref.key, ref.params);
}

/** True when the key has a string (in the current language or in English). */
export function hasKey(key: string): boolean {
  return current.has(key);
}

export function formatNumber(value: number, options?: NumberOptions): string {
  return current.formatNumber(value, options);
}

/** A year as a plain integer; zero and below as BC, in the language's words. */
export function formatYear(year: number): string {
  return current.formatYear(year);
}

export function formatList(items: readonly string[]): string {
  return current.formatList(items);
}

export function pluralCategory(value: number): Intl.LDMLPluralRule {
  return current.pluralCategory(value);
}

/** A star's name in the current language, and whether it is shown as written. */
export function starName(name: string, form?: string): StarName {
  return current.starName(name, form);
}
