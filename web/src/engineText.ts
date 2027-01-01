/**
 * Whether an engine text can be drawn from its reference (DEMO_PLAN 5.7). A reference is
 * drawn only when its own key and every reference nested in its parameters have a string;
 * otherwise the engine's English sentence is shown whole, marked as a fallback. A sentence
 * is never half in one language and half in another.
 */
import { JOIN_KEY, hasKey } from "./i18n/index";
import { personText } from "./person";
import type { TextParam, TextParams } from "./types";

/** The parameter the engine puts a director's name in, as a plain string in English. */
const PERSON_PARAMETER = "director";

function peopleIn(param: TextParam): TextParam {
  if (param === null || typeof param !== "object") return param;
  if (Array.isArray(param)) return param.map(peopleIn);
  const params = withPeople(param.params);
  return params ? { key: param.key, params } : { key: param.key };
}

/**
 * The same parameters with every person's name in the current language. The engine sends a
 * name as one English string; the catalogue holds its parts (`person.*`), so the name is
 * rendered here, at any depth, before the sentence around it.
 */
export function withPeople<P extends TextParams | undefined>(params: P): P {
  if (!params) return params;
  return Object.fromEntries(
    Object.entries(params).map(([name, value]) => [
      name,
      name === PERSON_PARAMETER && typeof value === "string" ? personText(value) : peopleIn(value),
    ]),
  ) as P;
}

function paramKnown(param: TextParam): boolean {
  if (param === null || typeof param !== "object") return true;
  if (Array.isArray(param)) return param.every(paramKnown);
  return referenceKnown(param.key, param.params);
}

/** True when `t(key, params)` would render without falling back anywhere inside it. */
export function referenceKnown(key: string | undefined, params?: TextParams): key is string {
  if (!key || !hasKey(key)) return false;
  // `text.join` has no string of its own: it is exactly as known as its parts.
  if (key === JOIN_KEY && !Array.isArray(params?.["parts"])) return false;
  return Object.values(params ?? {}).every(paramKnown);
}
