/**
 * The real stars the map draws: `data/star_catalog.json`, the same file the engine reads.
 * A star's position and spectral type are public astronomy, not game state, so the whole
 * catalogue is drawn from the first frame; which of them the programme has on its target list
 * comes from `ViewState.systems[]` and only decides brightness and captions (DEMO_PLAN 4.6).
 */
import catalogueData from "../../../data/star_catalog.json";

export interface CatalogueStar {
  name: string;
  /** Light-years. */
  distance: number;
  spectral_type: string | null;
  /** J2000 degrees. */
  ra: number;
  dec: number;
}

function isStar(value: unknown): value is CatalogueStar {
  if (typeof value !== "object" || value === null) return false;
  const star = value as Record<string, unknown>;
  return (
    typeof star["name"] === "string" &&
    typeof star["distance"] === "number" &&
    typeof star["ra"] === "number" &&
    typeof star["dec"] === "number"
  );
}

/** Every catalogue entry that carries a position; an entry without one cannot be drawn truly. */
export const CATALOGUE: readonly CatalogueStar[] = (
  (catalogueData as { stars?: unknown[] }).stars ?? []
)
  .filter(isStar)
  .map((star) => ({ ...star, spectral_type: typeof star.spectral_type === "string" ? star.spectral_type : null }));
