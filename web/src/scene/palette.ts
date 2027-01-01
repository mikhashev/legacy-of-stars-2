/**
 * What the displayed text says about a system, for the caption's `data-mood`. A pure function
 * (unit-tested in `tests/unit/scene/palette.test.ts`); nothing here touches Three.js.
 *
 * A star's colour and size are not here: they come from its temperature and luminosity
 * (`spectral.ts`), never from a palette.
 */

/* -------------------------------------------------------------- knowledge states */

/**
 * What the player has learned about a system, as far as the *displayed* text says it.
 *
 * `description` is `StarSystem.describe_civilization()` and is empty while `knowledge` is 0
 * (docs/reference/web_contract.md 6). Nothing here peeks at anything the engine did not print: the
 * three markers below are read straight off that sentence.
 */
export type SystemMood = "unknown" | "quiet" | "extinct" | "inhabited";

export function moodFor(knowledge: number, description: string): SystemMood {
  if (knowledge <= 0 || description.trim() === "") return "unknown";
  // "EXTINCT CIVILIZATION detected..." / "EXTINCT: Civilization went silent..."
  if (/EXTINCT/.test(description)) return "extinct";
  // "No signs of civilization detected." and "Faint signals detected. System appears
  // lifeless." both mention the keywords while saying the opposite, so they lose first.
  if (/no signs of civilization|appears lifeless/i.test(description)) return "quiet";
  // "civilization" covers five of the six full-knowledge stage sentences and every partial
  // one; "post-biological" catches the sixth, which never uses the word.
  if (/civilization|signals detected|post-biological/i.test(description)) return "inhabited";
  return "quiet";
}
