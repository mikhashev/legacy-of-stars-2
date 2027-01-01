import { useEffect } from "preact/hooks";
import { t } from "../i18n/index";
import type { Notice, Store } from "../store";

/** How long a passing line stays: long enough to read two sentences. */
const VISIBLE_MS = 7000;

/** A dismissable, self-hiding line: an engine refusal, or what an action just did. */
export function Toast({ notice, store }: { notice: Notice; store: Store }) {
  useEffect(() => {
    const timer = setTimeout(() => store.dismissToast(), VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [notice, store]);

  return (
    <button
      type="button"
      class="toast"
      role={notice.tone === "refusal" ? "alert" : "status"}
      data-testid="toast"
      data-tone={notice.tone}
      onClick={() => store.dismissToast()}
    >
      {"key" in notice ? t(notice.key, notice.params) : <span data-i18n-fallback>{notice.english}</span>}
    </button>
  );
}
