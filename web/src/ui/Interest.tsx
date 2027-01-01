/**
 * What the public makes of this generation so far: whether there is a discovery to show, what
 * its absence will cost, and a promise still to be kept. Every number is the engine's
 * (`ViewState.public_interest`).
 */
import { t } from "../i18n/index";
import type { ViewState } from "../types";

/** `warnOnly` leaves out what is going well: the handover asks only about what will be lost. */
export function Interest({ view, warnOnly = false }: { view: ViewState; warnOnly?: boolean }) {
  const interest = view.public_interest;
  if (!interest || view.game_over || view.demo?.ended) return null;
  const { news, quiet_loss: loss, pledge } = interest;
  return (
    <>
      {!news && loss > 0 && (
        <p class="dossier-text" data-testid="interest" data-news="false">
          <span class="scene-warning">{t("interest.none", { loss })}</span>
          {warnOnly && ` ${t("interest.what_counts")}`}
        </p>
      )}
      {news && !warnOnly && (
        <p class="dossier-text" data-testid="interest" data-news="true">
          {t("interest.some")}
        </p>
      )}
      {pledge && !(warnOnly && pledge.found >= pledge.needed) && (
        <p class="dossier-text" data-testid="pledge" data-found={pledge.found}>
          {t("interest.pledge", { needed: pledge.needed, year: pledge.year, found: pledge.found })}
        </p>
      )}
    </>
  );
}
