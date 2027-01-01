/**
 * A person's name in the current language. The engine names a director in English
 * ("Dr. Charlotte Brown"); the catalogue may hold each part of a name as `person.<token>`
 * ("dr", "charlotte", "brown"). A part with a string is shown in the language, a part
 * without one as written, so a name is never half-translated by guesswork.
 *
 * i18n-keys: person.*
 */
import { hasKey, t } from "./i18n/index";

export interface NamePart {
  text: string;
  /** True when the part has no catalogue string and is shown as written (`data-verbatim`). */
  verbatim: boolean;
}

/** The catalogue key of one part of a name: "Dr." -> `person.dr`, "O'Neil" -> `person.o_neil`. */
export function personKey(token: string): string {
  const slug = token
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return `person.${slug}`;
}

/** The parts of a name, in order, each in the language when the catalogue has it. */
export function personParts(name: string): NamePart[] {
  return name
    .split(/\s+/)
    .filter((token) => token !== "")
    .map((token) => {
      const key = personKey(token);
      return key !== "person." && hasKey(key) ? { text: t(key), verbatim: false } : { text: token, verbatim: true };
    });
}

/** The same name as plain text, for a parameter of another string. */
export function personText(name: string): string {
  return personParts(name)
    .map((part) => part.text)
    .join(" ");
}
