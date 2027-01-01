/**
 * The compact layout: a window too narrow for the three regions to lie over the sky (a phone,
 * a tablet held upright). One of four tabs fills the space between the status line and the
 * tab bar.
 */
import { useEffect, useState } from "preact/hooks";
import { COMPACT_QUERY } from "../layout";

/** True while the window is narrow; the component is drawn again when that changes. */
export function useCompact(): boolean {
  const [compact, setCompact] = useState(() => window.matchMedia(COMPACT_QUERY).matches);
  useEffect(() => {
    const query = window.matchMedia(COMPACT_QUERY);
    const changed = (): void => setCompact(query.matches);
    changed();
    query.addEventListener("change", changed);
    return () => query.removeEventListener("change", changed);
  }, []);
  return compact;
}
