/**
 * What stops the game (GDD 8.3): the pickers an action's parameters need, the handover, the
 * big events, the doctrine choice and the final report. Each is a scene: a column of text
 * over the dimmed sky, no box around it.
 *
 * None of these filter on affordability or add a rule the engine did not state: a picker
 * lists what the engine listed, and a refusal comes back as the engine's own answer.
 *
 * i18n-keys: moment.*, defence.*, score.*, verb.*
 */
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { formatYear, t } from "../i18n/index";
import { lastChangeObservation } from "../messageFate";
import { exportSave } from "../saves";
import type { Store } from "../store";
import type { ActionSpec, DefenseKind, DoctrineNeeds, GameEvent, PerformResult, ViewState } from "../types";
import { Interest } from "./Interest";
import { YEARS_PER_GENERATION, yearOfGeneration } from "./ribbonModel";
import { EngineText, Rich, Star, Verbatim, distanceParams, firstKey, starText } from "./text";

/* ---------------------------------------------------------------- the frame */

function Scene({
  title,
  eyebrow,
  testid,
  kind,
  tone,
  onClose,
  children,
}: {
  title: ComponentChildren;
  eyebrow?: string;
  testid: string;
  kind?: string;
  tone?: "threat" | "warm";
  /** Absent for a scene that must be answered. */
  onClose?: () => void;
  children: ComponentChildren;
}) {
  const panel = useRef<HTMLDivElement>(null);
  // Focus goes to the scene's main control, or to the scene itself, so the keyboard is
  // inside it from the first keystroke.
  useEffect(() => {
    const node = panel.current;
    (node?.querySelector<HTMLElement>("[data-autofocus]") ?? node)?.focus();
  }, []);
  return (
    <div class="scene-backdrop" onClick={onClose}>
      <div
        class="scene"
        role="dialog"
        aria-modal="true"
        data-testid={testid}
        data-kind={kind}
        data-tone={tone}
        tabIndex={-1}
        ref={panel}
        onClick={(event) => event.stopPropagation()}
      >
        <header class="scene-head">
          {eyebrow && <p class="eyebrow">{eyebrow}</p>}
          {onClose && (
            <button type="button" class="quiet-link" data-testid="dialog-close" onClick={onClose}>
              {t("sheet.close")}
            </button>
          )}
        </header>
        <h2 class="scene-title">{title}</h2>
        {children}
      </div>
    </div>
  );
}

/** The action points left, in words: a scene covers the gauge that shows them. */
function PointsLine({ view }: { view: ViewState }) {
  return (
    <p class="scene-facts">
      <Rich k="dialog.points" params={{ left: view.status.action_points, of: view.status.max_action_points }} />
    </p>
  );
}

/* ---------------------------------------------------------------- pickers */

export function SystemDialog({ view, spec, store }: { view: ViewState; spec: ActionSpec; store: Store }) {
  // The engine hands back the exact eligible list for an ark or a deep scan, drawn so that it
  // leaks nothing; a picker that listed every star would let a refusal be read as a finding.
  const names = store.eligibleSystems(spec);
  const eligible = names
    .map((name) => view.systems.find((system) => system.name === name))
    .filter((system): system is (typeof view.systems)[number] => system !== undefined);
  const emptyKey =
    spec.id === "genesis_seed" ? "dialog.no_ark_targets" : spec.id === "listen_swan_song" ? "dialog.no_scan_targets" : "stars.none";
  // The star picked on the map is only a default: every eligible star is listed below it.
  const preselected = store.state.selectedSystem;
  const preselectedIsEligible = eligible.some((system) => system.name === preselected);
  return (
    <Scene
      testid="dialog"
      eyebrow={t(`verb.${spec.id}`)}
      title={t("dialog.choose_star")}
      onClose={() => store.closeDialog()}
    >
      <PointsLine view={view} />
      {preselected && preselectedIsEligible && (
        <button type="button" class="act is-recommended" data-testid="dialog-confirm" data-autofocus onClick={() => store.pickSystem(preselected)}>
          <span class="act-label">{t("dialog.continue_with", { star: preselected })}</span>
        </button>
      )}
      {eligible.length === 0 ? (
        <p class="scene-text">{t(emptyKey)}</p>
      ) : (
        <ul class="choice-list">
          {eligible.map((system) => {
            const lastChange = lastChangeObservation(system.observations);
            return (
              <li key={system.name}>
                <button
                  type="button"
                  class="choice"
                  data-testid="dialog-option"
                  data-value={system.name}
                  aria-current={system.name === preselected ? "true" : undefined}
                  onClick={() => store.pickSystem(system.name)}
                >
                  <span class="choice-head">
                    <span class="choice-name">
                      <Star name={system.name} />
                    </span>
                    <span class="choice-cost">
                      <Rich k="unit.light_years_short" params={distanceParams(system.distance)} />
                    </span>
                  </span>
                  <span class="choice-note">
                    {system.spectral_type && (
                      <>
                        <Verbatim>{system.spectral_type}</Verbatim> &middot;{" "}
                      </>
                    )}
                    {t("stars.as_of", { year: system.observed_year })} &middot; {t("stars.knowledge", { value: Math.round(system.knowledge) })}
                    {lastChange && <> &middot; {t("dossier.last_change", { year: lastChange.year })}</>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Scene>
  );
}

export function TextDialog({ view, system, store }: { view: ViewState; system: string; store: Store }) {
  // State, not a closure variable: the screen re-renders on every store change, which would
  // otherwise drop whatever the player had typed.
  const [text, setText] = useState("");
  const target = view.systems.find((candidate) => candidate.name === system);
  return (
    <Scene
      testid="dialog"
      eyebrow={t("verb.send_message")}
      title={t("dialog.message_to", { star: system })}
      onClose={() => store.closeDialog()}
    >
      <PointsLine view={view} />
      {target && (
        <p class="scene-text">
          <Rich k="dialog.message_time" params={distanceParams(target.distance)} />
        </p>
      )}
      <textarea
        class="field field-area"
        data-testid="dialog-text"
        data-autofocus
        rows={5}
        aria-label={t("dialog.message_label")}
        placeholder={t("dialog.message_placeholder")}
        value={text}
        onInput={(event) => setText((event.target as HTMLTextAreaElement).value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && event.ctrlKey) store.submitText(text);
        }}
      />
      <div class="scene-actions">
        <button type="button" class="act" onClick={() => store.closeDialog()}>
          <span class="act-label">{t("dialog.cancel")}</span>
        </button>
        <button type="button" class="act is-recommended" data-testid="dialog-confirm" onClick={() => store.submitText(text)}>
          <span class="act-label">{t("dialog.send")}</span>
          <span class="act-cost key-hint">{t("dialog.send_key")}</span>
        </button>
      </div>
    </Scene>
  );
}

export function ThreatDialog({ view, store }: { view: ViewState; store: Store }) {
  return (
    <Scene testid="dialog" eyebrow={t("verb.defend")} title={t("dialog.which_threat")} onClose={() => store.closeDialog()}>
      {view.threats.length === 0 ? (
        <p class="scene-text">{t("dialog.no_threats")}</p>
      ) : (
        <ul class="choice-list">
          {view.threats.map((threat) => (
            <li key={threat.index}>
              <button
                type="button"
                class="choice"
                data-testid="dialog-option"
                data-value={threat.index - 1}
                onClick={() => store.pickThreat(threat.index - 1)}
              >
                <span class="choice-head">
                  <span class="choice-name">{t("ribbon.fleet", { star: threat.source })}</span>
                  <span class="choice-cost">{formatYear(threat.arrival_year)}</span>
                </span>
                <span class="choice-note">
                  {t("dossier.fleet_eta", { generations: threat.eta })} &middot;{" "}
                  {threat.defense_pct > 0 ? t("dossier.defence", { percent: threat.defense_pct }) : t("dossier.defence_none")}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Scene>
  );
}

const DEFENCES: readonly DefenseKind[] = ["emergency", "evacuate", "diplomacy"];

export function DefenseDialog({ view, store }: { view: ViewState; store: Store }) {
  return (
    <Scene testid="dialog" eyebrow={t("verb.defend")} title={t("dialog.which_defence")} onClose={() => store.closeDialog()}>
      <PointsLine view={view} />
      <ul class="choice-list">
        {DEFENCES.map((id) => (
          <li key={id}>
            <button type="button" class="choice" data-testid="dialog-option" data-value={id} onClick={() => store.pickDefense(id)}>
              <span class="choice-head">
                <span class="choice-name">{t(`defence.${id}.name`)}</span>
              </span>
              <span class="choice-note">
                <Rich k={`defence.${id}.detail`} />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Scene>
  );
}

/**
 * The handover: what this generation was spent on, what is left unspent, and the last
 * chance to go back. The list is `ViewState.generation_log`.
 */
export function AdvanceDialog({ view, store }: { view: ViewState; store: Store }) {
  const log = view.generation_log;
  const unspent = view.status.action_points;
  return (
    <Scene
      testid="dialog"
      eyebrow={t("status.generation", { generation: view.generation })}
      title={t("handover.title")}
      onClose={() => store.closeDialog()}
    >
      <p class="scene-text">{t("handover.lead", { year: view.year + YEARS_PER_GENERATION, years: YEARS_PER_GENERATION })}</p>
      {log.length === 0 ? (
        <p class="scene-text scene-warning">{t("handover.nothing_done", { years: YEARS_PER_GENERATION })}</p>
      ) : (
        <ol class="log">
          {log.map((entry, index) => (
            <li key={`${entry.action}-${index}`} class="log-row" data-tone="ours" data-action={entry.action}>
              <span class="log-body">
                <EngineText english={entry.summary} textKey={entry.summary_key} params={entry.summary_params} />
              </span>
            </li>
          ))}
        </ol>
      )}
      <Interest view={view} warnOnly />
      <p class="scene-facts" data-unspent={unspent}>
        <Rich k="handover.unspent" params={{ left: unspent, of: view.status.max_action_points }} />
      </p>
      <div class="scene-actions">
        <button type="button" class="act" onClick={() => store.closeDialog()}>
          <span class="act-label">{t("handover.back")}</span>
        </button>
        <button type="button" class="act is-recommended" data-testid="dialog-confirm" data-autofocus onClick={() => store.confirmAdvance()}>
          <span class="act-label">{t("verb.advance_generation")}</span>
          <span class="act-cost key-hint">{t("key.enter")}</span>
        </button>
      </div>
    </Scene>
  );
}

/** A talk with Earth: in plain words, or with a promise that has to be kept. */
export function OutreachDialog({ view, spec, store }: { view: ViewState; spec: ActionSpec; store: Store }) {
  const support = Math.round(view.status.public_support);
  const after = (gain: number): number => Math.min(100, support + gain);
  const pledge = spec.pledge;
  return (
    <Scene testid="dialog" eyebrow={t("verb.public_outreach")} title={t("outreach.title")} onClose={() => store.closeDialog()}>
      <ul class="choice-list">
        <li>
          <button type="button" class="choice" data-testid="dialog-option" data-value="careful" data-autofocus onClick={() => store.speakToEarth(false)}>
            <span class="choice-head">
              <span class="choice-name">{t("outreach.careful")}</span>
            </span>
            <span class="choice-note">{t("outreach.careful_note", { support, after: after(spec.support_gain ?? 0) })}</span>
          </button>
        </li>
        {pledge && (
          <li>
            <button type="button" class="choice" data-testid="dialog-option" data-value="pledge" onClick={() => store.speakToEarth(true)}>
              <span class="choice-head">
                <span class="choice-name">{t("outreach.pledge")}</span>
              </span>
              <span class="choice-note">
                {t("outreach.pledge_note", { support, after: after(pledge.support_gain), year: pledge.year, needed: pledge.needed, loss: pledge.loss })}
              </span>
            </button>
          </li>
        )}
      </ul>
      <p class="dossier-text">{t("outreach.scale")}</p>
      <p class="dossier-text">{t("interest.what_counts")}</p>
    </Scene>
  );
}

/** The pending question of a philosophical event. */
export function EventDialog({ view, store }: { view: ViewState; store: Store }) {
  const event = view.pending_event;
  // The engine can drop the pending event while this is open (a loaded save). Closing from
  // the render body would re-enter the store mid-render, so it happens in an effect.
  useEffect(() => {
    if (!event) store.closeDialog();
  }, [event, store]);
  if (!event) return null;
  return (
    <Scene
      testid="dialog"
      eyebrow={t("moment.philosophical_event")}
      title={<EngineText english={event.name} textKey={event.name_key} params={event.name_params} />}
      onClose={() => store.closeDialog()}
    >
      <p class="scene-text scene-pre">
        <EngineText english={event.description} textKey={event.description_key} params={event.description_params} />
      </p>
      <ul class="choice-list">
        {event.choices.map((choice, index) => (
          <li key={index}>
            <button type="button" class="choice" data-testid="dialog-option" data-value={index} onClick={() => void store.respondEvent(index)}>
              <span class="choice-head">
                <EngineText class="choice-name" english={choice.name} textKey={choice.name_key} params={choice.name_params} />
              </span>
              <EngineText class="choice-note" english={choice.description} textKey={choice.description_key} params={choice.description_params} />
            </button>
          </li>
        ))}
      </ul>
    </Scene>
  );
}

/* ---------------------------------------------------------------- doctrine */

/**
 * `research_tech`'s follow-up (docs/reference/web_contract.md 4). The technology is already
 * researched; only the doctrine's effects are pending, so nothing else can be done first.
 */
export function DoctrineModal({ needs, store }: { needs: DoctrineNeeds; store: Store }) {
  const name = firstKey([`doctrine.${needs.tech_id}.name`, `tech.${needs.tech_id}.name`]);
  const description = firstKey([`doctrine.${needs.tech_id}.description`]);
  return (
    <Scene
      testid="doctrine"
      eyebrow={t("choice.doctrine_eyebrow")}
      title={name ?? <span data-i18n-fallback>{needs.name}</span>}
    >
      <p class="scene-text">{description ?? <span data-i18n-fallback>{needs.description}</span>}</p>
      <p class="scene-note">
        <Rich k="choice.doctrine_lead" />
      </p>
      <ul class="choice-list">
        {needs.options.map((option) => {
          const optionName = firstKey([`doctrine.${needs.tech_id}.option.${option.index}.name`]);
          const optionText = firstKey([`doctrine.${needs.tech_id}.option.${option.index}.description`]);
          return (
            <li key={option.index}>
              <button
                type="button"
                class="choice"
                data-testid="doctrine-option"
                data-value={option.index}
                disabled={store.state.busy}
                onClick={() => void store.chooseDoctrine(option.index)}
              >
                <span class="choice-head">
                  <span class="choice-name">{optionName ?? <span data-i18n-fallback>{option.name}</span>}</span>
                </span>
                <span class="choice-note">{optionText ?? <span data-i18n-fallback>{option.description}</span>}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </Scene>
  );
}

/* ---------------------------------------------------------------- big events */

function EventBody({ event, view }: { event: GameEvent; view: ViewState }) {
  if (event.text_key) {
    const rendered = <EngineText class="scene-text scene-pre" english={event.text} textKey={event.text_key} params={event.text_params} />;
    if (event.kind === "briefing" || event.kind === "crisis" || event.kind === "bonus") return rendered;
  }
  switch (event.kind) {
    case "attack_warning": {
      const threat = view.threats.find((candidate) => candidate.source === event.data.system);
      return (
        <>
          <p class="scene-text">
            <Rich
              k="moment.attack_warning.text"
              params={{ star: event.data.system, year: yearOfGeneration(view, event.data.arrival_gen), generations: event.data.eta }}
            />
          </p>
          {threat?.launch_year !== undefined && threat.inferred_distance_ly !== undefined && (
            <p class="scene-text">
              <Rich k="moment.attack_warning.inferred" params={{ year: threat.launch_year, distance: threat.inferred_distance_ly }} />
            </p>
          )}
        </>
      );
    }
    case "attack_resolved":
      return (
        <p class="scene-text">
          {t("moment.attack_resolved.text", {
            star: event.data.system,
            support: event.data.support_loss,
            funding: event.data.funding_loss,
          })}
        </p>
      );
    case "response_received": {
      const known = event.data.template_id !== undefined && firstKey([event.data.template_id], event.data.params);
      return (
        <>
          <p class="scene-text">{t("moment.first_reply.text", { star: event.data.system })}</p>
          <blockquote class="scene-quote">{known ? known : <span data-i18n-fallback>{event.data.text}</span>}</blockquote>
          <p class="scene-note">
            <Rich k="moment.first_reply.note" />
          </p>
        </>
      );
    }
    case "game_over":
      return (
        <p class="scene-text">
          <EngineText english={event.data.reason || event.text} textKey={event.data.reason_key} params={event.data.reason_params} />
        </p>
      );
    default:
      return <EngineText class="scene-text scene-pre" english={event.text} textKey={event.text_key} params={event.text_params} />;
  }
}

/** The big beats, one at a time (`MODAL_EVENT_KINDS`, and the first reply). */
export function EventModal({ event, view, store }: { event: GameEvent; view: ViewState; store: Store }) {
  const kind = event.kind === "response_received" ? "first_reply" : event.kind;
  const source = event.kind === "attack_warning" || event.kind === "response_received" ? event.data.system : null;
  return (
    <Scene
      testid="event-modal"
      kind={event.kind}
      tone={event.kind === "attack_warning" || event.kind === "attack_resolved" ? "threat" : event.kind === "response_received" ? "warm" : undefined}
      eyebrow={formatYear(yearOfGeneration(view, event.generation))}
      title={t(`moment.${kind}`, source ? { star: source } : undefined)}
    >
      <EventBody event={event} view={view} />
      <div class="scene-actions">
        {event.kind === "philosophical_event" ? (
          <>
            <button type="button" class="act" onClick={() => store.dismissModal()}>
              <span class="act-label">{t("moment.later")}</span>
            </button>
            <button type="button" class="act is-recommended" data-testid="event-respond" data-autofocus onClick={() => store.respondToPendingEventNow()}>
              <span class="act-label">{t("moment.respond")}</span>
            </button>
          </>
        ) : (
          <>
            {source && view.systems.some((system) => system.name === source) && (
              <button
                type="button"
                class="act"
                onClick={() => {
                  store.selectSystem(source);
                  store.dismissModal();
                }}
              >
                <span class="act-label">{t("moment.open_dossier", { star: starText(source) })}</span>
              </button>
            )}
            <button type="button" class="act is-recommended" data-testid="event-continue" data-autofocus onClick={() => store.dismissModal()}>
              <span class="act-label">{t("moment.continue")}</span>
            </button>
          </>
        )}
      </div>
    </Scene>
  );
}

/* ---------------------------------------------------------------- final report */

function scoreLabel(label: string): ComponentChildren {
  const known = firstKey([`score.${label.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`]);
  return known ?? <span data-i18n-fallback>{label}</span>;
}

/**
 * The final report. The engine puts only the score and its breakdown in `data`; the rest is
 * its own long text, shown as written (allow-listed: the demo ends on the end card instead).
 * It is longer than the window, so no button takes the focus: that would open it at the bottom.
 */
export function SummaryModal({ store, result }: { store: Store; result: PerformResult }) {
  const data = result.data as { score: number; score_breakdown: Record<string, number> } | undefined;
  const generation = store.state.view?.generation ?? 0;

  const download = async (): Promise<void> => {
    try {
      exportSave(await store.exportSave(), `legacy-of-stars-final-gen${generation}.json`);
    } catch (error) {
      store.showToast("toast.export_failed", { reason: error instanceof Error ? error.message : String(error) });
    }
  };

  return (
    <Scene testid="summary" title={t("over.report")} onClose={() => store.closeSummary()}>
      {data && (
        <dl class="stats score">
          {Object.entries(data.score_breakdown).map(([label, value]) => (
            <div key={label}>
              <dt>{scoreLabel(label)}</dt>
              <dd>{value}</dd>
            </div>
          ))}
          <div class="score-total">
            <dt>{t("over.total")}</dt>
            <dd>{data.score}</dd>
          </div>
        </dl>
      )}
      <pre class="scene-text scene-pre" data-i18n-fallback>
        {result.message}
      </pre>
      <div class="scene-actions">
        <button type="button" class="act" onClick={() => void download()}>
          <span class="act-label">{t("saves.export")}</span>
        </button>
        <button type="button" class="act" onClick={() => store.backToStart()}>
          <span class="act-label">{t("over.new_game")}</span>
        </button>
      </div>
    </Scene>
  );
}
