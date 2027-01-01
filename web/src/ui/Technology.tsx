/**
 * The research sheet: what can be researched now, what lacks points, what is still closed and
 * why, and what is already known. Every technology opens in place to what is known of it
 * outside the game, what the game assumes, and the sources.
 *
 * i18n-keys: technology.status.*
 */
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { formatNumber, t } from "../i18n/index";
import type { Store } from "../store";
import type { ViewState } from "../types";
import { Part, Sheet } from "./Sheet";
import { yearOfGeneration } from "./ribbonModel";
import { opens, priceOf, researchBoard, scienceOf, type TechScience } from "./techModel";
import { EngineText, Rich, Verbatim } from "./text";

const nameOf = (id: string): string => t(`tech.${id}.name`);

/** Where a statement was read: links that open beside the game. */
export function Sources({ items }: { items: TechScience["sources"] }) {
  return (
    <>
      <p class="tech-label">{t("technology.sources")}</p>
      <ul class="tech-sources">
        {items.map((source) => (
          <li key={source.url}>
            <a href={source.url} target="_blank" rel="noopener noreferrer">
              <Verbatim>{source.cite}</Verbatim>
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}

/** What is known of a technology outside the game. */
function Details({ id, view }: { id: string; view: ViewState }) {
  const science = scienceOf(id);
  const ahead = opens(id).filter((next) => !view.technologies.researched.includes(next));
  return (
    <div class="tech-details" data-testid="tech-details">
      {science && (
        <>
          <p class="tech-fact">
            <span class="tech-label">{t("technology.in_reality")}</span>
            <span class="tech-status" data-status={science.status}>
              {t(`technology.status.${science.status}`)}
            </span>
          </p>
          <p>
            <Rich k={`tech.${id}.science`} />
          </p>
          <p class="tech-label">{t("technology.assumed")}</p>
          <p>
            <Rich k={`tech.${id}.assumption`} />
          </p>
          <Sources items={science.sources} />
        </>
      )}
      {ahead.length > 0 && (
        <p class="tech-ahead">{t("technology.opens", { items: ahead.map(nameOf) })}</p>
      )}
    </div>
  );
}

/** One technology: its name opens the details, and the button, when there is one, buys it. */
function Row({
  id,
  view,
  cost,
  note,
  action,
  brief,
}: {
  id: string;
  view: ViewState;
  cost?: string;
  note?: ComponentChildren;
  action?: ComponentChildren;
  /** Leaves the description for the opened row. */
  brief?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <li class="tech-row" data-tech={id} data-open={open ? "true" : "false"}>
      <button type="button" class="tech-toggle" data-testid="tech-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span class="choice-name">{nameOf(id)}</span>
        {cost && <span class="choice-cost">{cost}</span>}
      </button>
      {(!brief || open) && (
        <p class="choice-text">
          <Rich k={`tech.${id}.description`} />
        </p>
      )}
      {note}
      {open && <Details id={id} view={view} />}
      {action}
    </li>
  );
}

export function TechnologySheet({ view, store }: { view: ViewState; store: Store }) {
  const points = view.status.research_points;
  const board = researchBoard(view);
  const busy = store.state.busy || store.state.pendingDoctrine !== null;
  return (
    <Sheet name="technology" store={store} closeTestid="dialog-close">
      <p class="sheet-lead">
        <Rich k="technology.points" params={{ points, income: formatNumber(view.status.passive_rp, { digits: 1 }) }} />
      </p>
      <p class="sheet-note">{t("technology.lead")}</p>
      {/* The research picker of the old interface lives here, under its old test ids. */}
      <div data-testid="dialog">
        <Part title={t("technology.ready", { count: board.ready.length })}>
          {board.ready.length === 0 && (
            <p class="sheet-text">{t(board.waiting.length > 0 ? "technology.ready_none" : "technology.none")}</p>
          )}
          <ul class="tech-list" data-testid="tech-ready">
            {board.ready.map((tech) => (
              <Row
                key={tech.id}
                id={tech.id}
                view={view}
                action={
                  <button
                    type="button"
                    class="act tech-buy"
                    data-testid="dialog-option"
                    data-value={tech.id}
                    disabled={busy}
                    onClick={() => store.researchTech(tech.id)}
                  >
                    <span class="act-label">{t("verb.research_tech")}</span>
                    <span class="act-cost">{t("cost.rp", { n: priceOf(tech) })}</span>
                  </button>
                }
              />
            ))}
          </ul>
        </Part>
        {board.waiting.length > 0 && (
          <Part title={t("technology.waiting", { count: board.waiting.length })}>
            <ul class="tech-list" data-tone="waiting" data-testid="tech-waiting">
              {board.waiting.map(({ tech, missing, generations }) => (
                <Row
                  key={tech.id}
                  id={tech.id}
                  view={view}
                  cost={t("technology.cost", { cost: priceOf(tech) })}
                  note={
                    <p class="choice-note" data-tone="locked">
                      {t("technology.short", { missing })}
                      {generations !== null && (
                        <> {t("technology.short_until", { generations, year: yearOfGeneration(view, view.generation + generations) })}</>
                      )}
                    </p>
                  }
                />
              ))}
            </ul>
          </Part>
        )}
        {(board.closed.length > 0 || board.beyond > 0) && (
          <Part title={t("technology.closed", { count: board.closed.length + board.beyond })}>
            <ul class="tech-list" data-tone="closed" data-testid="tech-closed">
              {board.closed.map((entry) => (
                <Row
                  key={entry.id}
                  id={entry.id}
                  view={view}
                  brief
                  cost={t("technology.cost", { cost: entry.cost })}
                  note={
                    <p class="choice-note" data-tone="locked">
                      {entry.needs.length > 0 && <>{t("technology.needs_first", { items: entry.needs.map(nameOf) })} </>}
                      {entry.fromGeneration !== null && (
                        <>{t("technology.not_before", { generation: entry.fromGeneration, year: yearOfGeneration(view, entry.fromGeneration) })} </>
                      )}
                      {entry.tech?.locked && (
                        <>
                          {t("technology.locked")}{" "}
                          <EngineText english={entry.tech.locked} textKey={entry.tech.locked_key} params={entry.tech.locked_params} />
                        </>
                      )}
                    </p>
                  }
                />
              ))}
            </ul>
            {board.beyond > 0 && <p class="sheet-note">{t("technology.beyond", { count: board.beyond })}</p>}
          </Part>
        )}
      </div>
      {view.active_doctrines.length > 0 && (
        <Part title={t("technology.doctrines")}>
          <ul class="plain-list">
            {view.active_doctrines.map((name, index) => {
              // The engine's id of a doctrine in force is `<technology id>.<option index>`.
              const [tech, option] = (view.active_doctrine_ids?.[index] ?? "").split(".");
              return (
                <li key={name}>
                  {tech && option ? t(`doctrine.${tech}.option.${option}.name`) : <span data-i18n-fallback>{name}</span>}
                </li>
              );
            })}
          </ul>
        </Part>
      )}
      <Part title={t("technology.researched", { count: view.technologies.researched.length })}>
        <ul class="tech-list" data-testid="tech-researched">
          {view.technologies.researched.map((id) => (
            <Row key={id} id={id} view={view} brief />
          ))}
        </ul>
      </Part>
    </Sheet>
  );
}
