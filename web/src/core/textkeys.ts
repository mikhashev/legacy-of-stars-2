/**
 * Text as a key plus parameters: `src/textkeys.py`, where the idea is explained. The English is
 * composed as it always was and carries the key and the parameters it was made from, so that the
 * interface can say the same in any language.
 *
 * A JavaScript string cannot carry anything, so a `Text` is an object here, and what loses the
 * reference in Python by being a plain string has to be asked for: `english(text)` or `${text}`.
 */
export type Param = string | number | boolean | null | Ref | Param[];

export interface Ref {
  key: string;
  params: Record<string, Param>;
}

export class Text implements Ref {
  constructor(
    readonly english: string,
    readonly key: string,
    readonly params: Record<string, Param> = {},
  ) {}

  toString(): string {
    return this.english;
  }

  /** In a save or an answer it is the English, as Python's is; the reference goes beside it. */
  toJSON(): string {
    return this.english;
  }
}

/** A text of the game, or words that are nobody's translation: a player's letter, a name. */
export type Words = string | Text;

export const english = (words: Words): string => (typeof words === "string" ? words : words.english);

/** Texts joined: both sides know the key without a catalogue entry. */
export const JOIN_KEY = "text.join";

/** Anything that may be given as a parameter: a `Text` becomes its reference. */
export type Given = string | number | boolean | null | Text | Ref | readonly Given[];

function plain(value: Given): Param {
  if (value === null || typeof value !== "object") return value;
  if (value instanceof Text) return { key: value.key, params: { ...value.params } };
  if (Array.isArray(value)) return value.map(plain);
  const { key, params } = value as Ref;
  return { key, params: plainAll(params) };
}

const plainAll = (params: Record<string, Given>): Record<string, Param> =>
  Object.fromEntries(Object.entries(params).map(([name, value]) => [name, plain(value)]));

/** `words`, unchanged, carrying `key` and `params`. */
export const text = (key: string, words: string, params: Record<string, Given> = {}): Text => new Text(words, key, plainAll(params));

/** The parts joined, each keeping its reference. */
export const join = (parts: readonly Words[], sep = "\n"): Text => text(JOIN_KEY, parts.map(english).join(sep), { parts, sep });

export const ref = (words: Words | null): Ref | null => (words instanceof Text ? { key: words.key, params: { ...words.params } } : null);

/** `name`, and beside it `name_key` and `name_params` when the words have a reference and are not empty. */
export function fields(name: string, words: Words | null): Record<string, unknown> {
  const said = words === null ? "" : english(words);
  const reference = ref(words);
  return reference && said ? { [name]: said, [`${name}_key`]: reference.key, [`${name}_params`]: reference.params } : { [name]: said };
}

/** As `fields`, but what is missing stays null. */
export const keyed = (name: string, words: Words | null): Record<string, unknown> => (words === null ? { [name]: null } : fields(name, words));

/** `template_id` and `params` of a bank text, nothing for a plain string. */
export function templateFields(words: Words): { template_id?: string; params?: Record<string, Param> } {
  const reference = ref(words);
  return reference && english(words) ? { template_id: reference.key, params: reference.params } : {};
}

/** The text a saved pair stood for; the words themselves when no reference was saved. */
export const restore = (words: string, reference: Partial<Ref> | null | undefined): Words =>
  typeof reference?.key === "string" ? new Text(words, reference.key, reference.params ?? {}) : words;

/** An id for what the engine knows by an English name: `The WOW! Response` is `the_wow_response`. */
export const identifier = (name: string): string =>
  name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).join("_");
