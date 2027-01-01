import { t } from "../i18n/index";
import type { ProgressMessage } from "../types";

/** Shown while the engine starts in its worker: the title and a hairline that fills. */
export function LoadingScreen({ progress, error }: { progress: ProgressMessage | null; error: string | null }) {
  const pct = Math.round(progress?.pct ?? 0);
  return (
    <main class="title-screen loading-screen" data-ready={error ? "failed" : "false"}>
      <div class="title-block">
        <p class="eyebrow">{t("title.demo")}</p>
        <h1 class="title-name">{t("title.name")}</h1>
        {error ? (
          <p class="title-text" role="alert">
            {t("loading.failed")} <span data-verbatim>{error}</span>
          </p>
        ) : (
          <>
            <div class="loading-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={t("loading.label")}>
              <span style={{ width: `${pct}%` }} />
            </div>
            <p class="title-facts">{t("loading.label")}</p>
          </>
        )}
      </div>
    </main>
  );
}
