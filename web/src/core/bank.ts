/**
 * The written words of the game: answers of civilizations, last messages, the Wow! texts
 * (`src/content.py`, `data/templates/`). Which texts fit a decision of the engine is hidden, so a
 * text is known to the player by an opaque id only, and its reference says no more than the text.
 *
 * The core opens no files: the tables are given to it.
 */
import type { TextProvider, TextRequest } from "./provider";
import { split, toFloat } from "./python";
import type { PyRandom } from "./random";
import { JOIN_KEY, join, text, type Given, Text, type Words } from "./textkeys";

type Variants = readonly string[];
type Groups = Readonly<Record<string, Variants | string>>;

export interface BankTables {
  /** `data/templates/alien_replies.json`: by strategy, then by the kind of civilization. */
  readonly alien_replies: Readonly<Record<string, Groups | string>>;
  readonly swan_songs: Groups;
  readonly wow_responses: Groups;
  readonly special_messages: Groups;
  /** Every `data/templates/*.en.json` in one: the English of each id. */
  readonly english: Readonly<Record<string, string>>;
  /** The keys of `data/i18n/en.json` that begin with `person.`: names another language writes its own way. */
  readonly people: ReadonlySet<string>;
}

/** What is said when a group is empty: ids of `fallbacks.en.json`. */
const ANY_REPLY = "bank.b943cb";
const ANY_SWAN_SONG = "bank.b83ecc";
const ANY_WOW_REPLY = "bank.6348c4";
const ANY_DIRECTOR_DRAFT = "bank.71bbff";

/** `{name}`, `{name, format}` or `{name, format, style}`. */
const PLACEHOLDER = /\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*(?:,\s*([a-z]+)\s*(?:,[^{}]*)?)?\}/g;
/** `[[term|shown text]]`. */
const TERM = /\[\[[a-z0-9_]+\|([^[\]]*)\]\]/g;
/** A placeholder whose value has another name in the engine. */
const source = (placeholder: string): string => (placeholder === "program_traits" ? "traits" : placeholder);

type Context = Readonly<Record<string, unknown>>;
const has = (context: Context, name: string): boolean => Object.hasOwn(context, name);

/** The English of a template. An unknown placeholder stays, as `{name}`. */
export const fill = (template: string, context: Context): string =>
  template.replace(TERM, "$1").replace(PLACEHOLDER, (_, placeholder: string) => {
    const name = source(placeholder);
    return has(context, name) ? String(context[name]) : `{${name}}`;
  });

export class Bank implements TextProvider {
  constructor(
    private readonly tables: BankTables,
    private readonly stream: PyRandom,
  ) {}

  compose({ kind, intent, voice, context = {} }: TextRequest): Words {
    const { wow_responses: wow, special_messages: special } = this.tables;
    switch (kind) {
      case "reply":
        return this.reply(intent ?? "", voice ?? "any", context);
      case "swan_song":
        return this.swanSong(intent ?? "", voice ?? null, context);
      case "wow_reply":
        return this.pick(wow.friendly, context) ?? this.written(ANY_WOW_REPLY, context);
      case "director_draft":
        return this.pick(wow.director_message, context) ?? this.written(ANY_DIRECTOR_DRAFT, context);
      case "special":
        // A message nobody wrote has no text to refer to: its name is all there is to show.
        return this.pick(special[intent ?? ""], context) ?? fill(`{system}: ${(intent ?? "").replaceAll("_", " ")}`, context);
    }
  }

  private reply(strategy: string, voice: string, context: Context): Words {
    const { alien_replies: replies } = this.tables;
    const groups = [replies[strategy], replies.LR].find((block) => typeof block === "object" && Object.keys(block).length > 0) as Groups | undefined;
    return this.pick(groups?.[voice]?.length ? groups[voice] : groups?.any, context) ?? this.written(ANY_REPLY, context);
  }

  private swanSong(category: string, voice: string | null, context: Context): Words {
    const { swan_songs: songs } = this.tables;
    const song = this.pick(songs[category], context) ?? this.written(ANY_SWAN_SONG, context);
    const suffix = voice === "failed_transition" ? this.pick(songs.failed_transition_suffix, context) : null;
    if (suffix === null) return song;
    // A reference that covered half of a text would show the other half in English without saying so.
    return song instanceof Text && suffix instanceof Text ? join([song, suffix], "\n\n") : `${song}\n\n${suffix}`;
  }

  /** One of the variants, by the stream; null, and nothing drawn, when there are none. */
  private pick(variants: Variants | string | undefined, context: Context): Words | null {
    if (!Array.isArray(variants) || variants.length === 0) return null;
    return this.written(this.stream.choice(variants as Variants), context);
  }

  /** The text of an id. What is no id is a text itself, one no other language has. */
  private written(id: string, context: Context): Words {
    const template = this.tables.english[id];
    return template === undefined ? fill(id, context) : text(id, fill(template, context), this.params(template, context));
  }

  /** The values a text shows, and only those. */
  private params(template: string, context: Context): Record<string, Given> {
    const params: Record<string, Given> = {};
    for (const [, name, format] of template.matchAll(PLACEHOLDER))
      if (has(context, source(name!))) params[name!] = this.param(source(name!), format, context);
    return params;
  }

  /** Three values come as finished English, of which a reference needs the parts. */
  private param(name: string, format: string | undefined, context: Context): Given {
    const value = context[name] as Given;
    if (name === "existence_duration") {
      const years = context.existence_years;
      return typeof years === "number" ? { key: "bank.duration.years", params: { n: years } } : value;
    }
    if (typeof value !== "string") return value;
    if (name === "traits") return value && value.split(",").map((trait) => ({ key: `bank.trait.${trait.trim().replaceAll(" ", "_")}`, params: {} }));
    if (name === "director") return this.person(value);
    return format === "number" ? (toFloat(value) ?? value) : value;
  }

  /** `Dr. Charlotte Brown` by its words, each a key where the catalogue has one. */
  private person(name: string): Given {
    const parts = split(name).map((word): Given => {
      const key = `person.${word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")}`;
      return this.tables.people.has(key) ? { key, params: {} } : word;
    });
    return parts.every((part) => typeof part === "string") ? name : { key: JOIN_KEY, params: { parts: parts as never, sep: " " } };
  }
}
