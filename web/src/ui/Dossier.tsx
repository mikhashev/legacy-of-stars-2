/**
 * The dossier region, right (DEMO_PLAN 4.4, GDD 8.1): the selected star as its light shows
 * it, with the year that light left it as the most prominent line after the name; the
 * programme's own summary when no star is selected; the verbs at the foot.
 *
 * Every year here is one the engine published. The correspondence rows are the star's
 * `messages_sent[]` and `responses[]`, in the order of their dates.
 *
 * i18n-keys: star_kind.*, verb.*, fate.*
 */
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { formatYear, hasKey, t } from "../i18n/index";
import { explanationRef, inFlightHintRef, lastChangeObservation, messageFateRef } from "../messageFate";
import type { Store } from "../store";
import type { ActionId, ActionSpec, SentMessage, StarSystem, TextRef, Threat, ViewState } from "../types";
import { Interest } from "./Interest";
import { PROGRAMME_VERBS, SITUATIONAL_VERBS, STAR_VERBS, VERB_CODES, recommendedVerb, specOf } from "./actions";
import { YEARS_PER_GENERATION, arrivalYear, awaitsReply, fleetListed, yearOfGeneration } from "./ribbonModel";
import { TwoScales } from "./TwoScales";
import { neighbourStanding } from "./scalesModel";
import { starKindKey } from "./starKind";
import { researchBoard } from "./techModel";
import { EngineText, Rich, Star, Verbatim, distanceParams, firstKey, starText } from "./text";
import { Term } from "./Term";

/* ---------------------------------------------------------------- small pieces */

function Section({ title, tone, children }: { title: string; tone?: "threat"; children: ComponentChildren }) {
  return (
    <section class="dossier-section" data-tone={tone}>
      <h2 class="section-label">{title}</h2>
      {children}
    </section>
  );
}

function Ref({ value }: { value: TextRef }) {
  return <Rich k={value.key} {...(value.params ? { params: value.params } : {})} />;
}

/** A sentence with one year in it, the year set upright and heavier (look bible 4.3). */
function WithYear({ k, year }: { k: string; year: number }) {
  const shown = formatYear(year);
  const [before, after] = t(k, { year }).split(shown);
  if (after === undefined) return <>{before}</>;
  return (
    <>
      {before}
      <b>{shown}</b>
      {after}
    </>
  );
}

/* ---------------------------------------------------------------- correspondence */

interface Row {
  year: number;
  /** A reply window that is already open: its year is drawn with a dash after it. */
  since?: boolean;
  tone: "ours" | "theirs" | "open" | "clear" | "quiet";
  testid?: string;
  body: ComponentChildren;
}

function messageRows(view: ViewState, system: StarSystem, message: SentMessage, index: number, replies: string[], rows: Row[]): void {
  const sent = yearOfGeneration(view, message.generation);
  const lands = arrivalYear(view, message);
  const hint = inFlightHintRef(message, system.distance, system.observed_year);
  const explained = explanationRef(message);
  rows.push({
    year: sent,
    tone: "ours",
    body: (
      <>
        {t(lands > view.year ? "dossier.sent_arrives" : "dossier.sent_arrived", { year: lands, again: index > 0 ? "yes" : "no" })}
        {message.text && (
          <span class="log-letter" data-verbatim>
            {message.text}
          </span>
        )}
        {hint && lands > view.year && (
          <span class="log-note">
            <Ref value={hint} />
          </span>
        )}
      </>
    ),
  });

  if (message.fate === "replied") {
    const reply = replies.shift();
    if (reply !== undefined) {
      rows.push({
        year: message.expected_reply_year ?? yearOfGeneration(view, message.arrival_gen),
        tone: "theirs",
        body: <Reply system={system} text={reply} />,
      });
    }
  } else if (message.fate === "nobody") {
    rows.push({ year: sent, tone: "quiet", body: <Ref value={messageFateRef(message)} /> });
  } else if (awaitsReply(message) && message.expected_reply_year !== undefined) {
    const opens = message.expected_reply_year;
    const open = opens <= view.year;
    rows.push({
      year: opens,
      since: open,
      tone: "open",
      testid: "dossier-reply-window",
      body: (
        <>
          {open ? <Rich k="dossier.reply_open" params={{ years: view.year - opens }} /> : <Rich k="dossier.reply_from" />}
          {/* Once the light has explained the silence, "the reason is unknown" is no longer true. */}
          {message.fate === "unanswered" && !explained && (
            <span class="log-note">
              <Ref value={messageFateRef(message)} />
            </span>
          )}
          {explained && (
            <span class="log-note">
              <Ref value={explained} />
            </span>
          )}
        </>
      ),
    });
  }

  // An all-clear that has passed has nothing left to say: the row is for a date still ahead.
  // And none beside a fleet already seen leaving this star: its own date is in the section above.
  if (
    message.all_clear_year !== undefined &&
    message.all_clear_year > view.year &&
    message.fate !== "nobody" &&
    !fleetListed(view, system.name)
  ) {
    rows.push({
      year: message.all_clear_year,
      tone: "clear",
      testid: "dossier-all-clear",
      body: <Rich k="dossier.all_clear" />,
    });
  }
}

/** Their words, from the bank reference when the reply has one; long ones open on a press. */
function Reply({ system, text }: { system: StarSystem; text: string }) {
  const [open, setOpen] = useState(false);
  const at = system.responses.indexOf(text);
  const ref = at >= 0 ? system.response_refs?.[at] : undefined;
  const known = ref && hasKey(ref.template_id);
  return (
    <button type="button" class="reply-toggle" aria-expanded={open} onClick={() => setOpen((was) => !was)}>
      {t("dossier.they_answered")}{" "}
      {known ? <q>{t(ref.template_id, ref.params)}</q> : <q data-i18n-fallback>{text}</q>}
    </button>
  );
}

function Correspondence({ view, system }: { view: ViewState; system: StarSystem }) {
  const rows: Row[] = [];
  const replies = [...system.responses];
  system.messages_sent.forEach((message, index) => messageRows(view, system, message, index, replies, rows));
  // A reply the list could not pair with a message of ours (an older save) still belongs here.
  const unpaired = replies;
  if (rows.length === 0 && unpaired.length === 0) return null;
  // Stable: rows of the same year keep the order they were written in.
  const ordered = rows.map((row, index) => ({ row, index })).sort((a, b) => a.row.year - b.row.year || a.index - b.index);
  return (
    <Section title={t("dossier.correspondence")}>
      <ol class="log">
        {ordered.map(({ row, index }) => (
          <li key={index} class="log-row" data-tone={row.tone} data-testid={row.testid} data-year={row.year}>
            <time>
              {formatYear(row.year)}
              {row.since && <span aria-hidden="true">&thinsp;&ndash;</span>}
            </time>
            <span class="log-body">{row.body}</span>
          </li>
        ))}
        {unpaired.map((text, index) => (
          <li key={`reply-${index}`} class="log-row" data-tone="theirs">
            <time aria-hidden="true">&mdash;</time>
            <span class="log-body">
              <Reply system={system} text={text} />
            </span>
          </li>
        ))}
      </ol>
    </Section>
  );
}

/* ---------------------------------------------------------------- threats */

function threatType(threat: Threat): ComponentChildren {
  const known = firstKey([`attack.${threat.attack_type}`]);
  return known ?? <span data-i18n-fallback>{threat.type_label}</span>;
}

function ThreatSection({ threat }: { threat: Threat }) {
  const stage = firstKey([`stage.${threat.enemy_stage.toLowerCase()}`]);
  const taken = (threat.actions_taken_ids ?? []).map((id) => firstKey([`defence.${id}.name`]) ?? id);
  return (
    <Section title={t("dossier.launch_seen")} tone="threat">
      <ul class="facts-list">
        {threat.launch_year !== undefined && (
          <li>
            <WithYear k="dossier.launch_light_left" year={threat.launch_year} />
          </li>
        )}
        {threat.inferred_distance_ly !== undefined && (
          <li>
            <Rich k="dossier.fleet_inferred" params={{ distance: threat.inferred_distance_ly }} />
          </li>
        )}
        <li>
          <WithYear k="dossier.fleet_arrives" year={threat.arrival_year} /> {t("dossier.fleet_eta", { generations: threat.eta })}
        </li>
        {typeof threat.peace_answer_year === "number" && (
          <li data-testid="peace-offered">
            <WithYear k="dossier.peace_offered" year={threat.peace_answer_year} />
          </li>
        )}
        <li>
          {t("dossier.fleet_type")} {threatType(threat)}
          {stage && <> &middot; {t("dossier.fleet_stage", { stage })}</>}
        </li>
        <li>
          {threat.defense_pct > 0
            ? t("dossier.defence", { percent: threat.defense_pct })
            : t("dossier.defence_none")}
          {taken.length > 0 && <> {t("dossier.defence_taken", { items: taken })}</>}
        </li>
      </ul>
    </Section>
  );
}

/* ---------------------------------------------------------------- the star */

function StarDossier({ view, system, store }: { view: ViewState; system: StarSystem; store: Store }) {
  const kind = starKindKey(system.spectral_type);
  const lastChange = lastChangeObservation(system.observations);
  const threats = view.threats.filter((threat) => threat.source === system.name);
  const standing = neighbourStanding(system);
  return (
    <>
      <header class="dossier-head">
        <div class="eyebrow">
          <span>{t("dossier.eyebrow")}</span>
          <button type="button" class="quiet-link" onClick={() => store.selectSystem(null)}>
            {t("dossier.close")}
          </button>
        </div>
        <h1 class="dossier-name" data-testid="dossier-title">
          <Star name={system.name} />
        </h1>
        <div class="facts">
          {system.spectral_type && (
            <span>
              <Term id="spectral_type">
                <Verbatim>{system.spectral_type}</Verbatim>
              </Term>
            </span>
          )}
          <span>
            <Rich k="unit.light_years" params={distanceParams(system.distance)} />
          </span>
          {kind && <span>{t(kind)}</span>}
        </div>
        <p class="asof" data-testid="dossier-observed-year" data-year={system.observed_year}>
          <WithYear k="dossier.as_of" year={system.observed_year} />
        </p>
        <button type="button" class="quiet-link star-view" data-testid="star-view" onClick={() => store.openSystem(system.name)}>
          {t("view.star_system")}
        </button>
      </header>

      <Section title={t("dossier.light_shows")}>
        <p class="dossier-text">
          {system.description ? (
            <EngineText english={system.description} textKey={system.description_key} params={system.description_params} />
          ) : (
            t("dossier.nothing_studied")
          )}
        </p>
        <div class="meter">
          <span class="meter-label">
            <Rich k="dossier.knowledge" />
          </span>
          <span class="meter-track" style={{ "--p": `${Math.min(100, Math.max(0, system.knowledge))}%` }} />
          <span class="meter-value">{t("unit.percent", { value: Math.round(system.knowledge) })}</span>
        </div>
        {lastChange && (
          <p class="dossier-aside">
            <WithYear k="dossier.last_change" year={lastChange.year} />
          </p>
        )}
        {system.is_seeded && <p class="dossier-aside">{t("dossier.seeded")}</p>}
        {system.observations.length > 0 && (
          <details class="observations">
            <summary>{t("dossier.observations", { count: system.observations.length })}</summary>
            <ol class="log">
              {system.observations.map((observation, index) => (
                <li key={index} class="log-row" data-tone="quiet">
                  <time>{formatYear(observation.year)}</time>
                  <span class="log-body">
                    {t("dossier.light_of", { year: observation.observed_year })}{" "}
                    <EngineText english={observation.summary} textKey={observation.summary_key} params={observation.summary_params} />
                  </span>
                </li>
              ))}
            </ol>
          </details>
        )}
      </Section>

      {threats.map((threat) => (
        <ThreatSection key={threat.index} threat={threat} />
      ))}

      <Correspondence view={view} system={system} />

      {standing && (
        <Section title={t("scales.title")}>
          <TwoScales standing={standing} whose="theirs" />
          <p class="dossier-aside">{t("scales.note_theirs", { year: system.observed_year })}</p>
        </Section>
      )}
    </>
  );
}

/* ---------------------------------------------------------------- the programme */

function ProgrammeDossier({ view, store }: { view: ViewState; store: Store }) {
  const log = view.generation_log;
  const state = store.state;
  // The undo stack is about this generation's decisions, so it follows the log on screen.
  const canUndo = state.undo.available && log.length > 0 && !state.busy && !state.pendingDoctrine;
  return (
    <>
      <header class="dossier-head">
        <div class="eyebrow">
          <span>{t("programme.eyebrow")}</span>
        </div>
        <h1 class="dossier-name" data-testid="programme-title">
          {t("programme.title")}
        </h1>
        <div class="facts is-stacked">
          <span>{t("programme.stars_known", { known: view.catalog.known, total: view.catalog.total })}</span>
          <span>{t("programme.contacts_count", { contacts: view.contacts, goal: view.contacts_goal })}</span>
        </div>
        <p class="asof">{t("programme.as_of")}</p>
      </header>

      <Section title={t("programme.this_generation")}>
        <Interest view={view} />
        {log.length === 0 ? (
          <p class="dossier-text">{t("programme.nothing_done")}</p>
        ) : (
          <ol class="log generation-log">
            {log.map((entry, index) => {
              const label = t(index === log.length - 1 ? "programme.undo_this" : "programme.undo_from_here");
              return (
                <li key={`${entry.action}-${index}`} class="log-row" data-tone="ours" data-action={entry.action}>
                  <span class="log-body">
                    <EngineText english={entry.summary} textKey={entry.summary_key} params={entry.summary_params} />
                  </span>
                  <button
                    type="button"
                    class="quiet-link"
                    disabled={!canUndo}
                    title={label}
                    aria-label={label}
                    onClick={() => void store.undoRowAndLater(index)}
                  >
                    {t("programme.undo_mark")}
                  </button>
                </li>
              );
            })}
          </ol>
        )}
        {log.length > 0 && (
          <button type="button" class="quiet-link" disabled={!canUndo} onClick={() => void store.undoLastAction()}>
            {t("programme.undo_last")}
          </button>
        )}
      </Section>

      {view.threats.length > 0 && (
        <Section title={t("programme.threats")} tone="threat">
          <ol class="log">
            {view.threats.map((threat) => (
              <li key={threat.index} class="log-row" data-tone="threat">
                <time>{formatYear(threat.arrival_year)}</time>
                <button type="button" class="log-body log-link" onClick={() => store.selectSystem(threat.source)}>
                  {t("ribbon.fleet", { star: threat.source })}
                </button>
              </li>
            ))}
          </ol>
        </Section>
      )}

      {view.pending_event && (
        <Section title={t("programme.question")}>
          <p class="dossier-text">{t("programme.question_waits")}</p>
        </Section>
      )}
    </>
  );
}

/* ---------------------------------------------------------------- the verbs */

function Cost({ spec }: { spec: ActionSpec }) {
  if (spec.id === "advance_generation") return <span class="act-cost">{t("verb.handover_cost", { years: YEARS_PER_GENERATION })}</span>;
  if (!spec.cost) return null;
  return <EngineText class="act-cost" english={spec.cost} textKey={spec.cost_key} params={spec.cost_params} />;
}

function Verb({
  spec,
  store,
  recommended,
  note,
  children,
}: {
  spec: ActionSpec;
  store: Store;
  recommended: boolean;
  /** A line under the verb: what it is for. */
  note?: string;
  /** Said in place of the cost. */
  children?: ComponentChildren;
}) {
  const disabled = store.state.busy || store.state.pendingDoctrine !== null;
  // Not a lock, the engine refuses by itself: the button only says that the points are gone.
  const unpaid = (spec.cost_key === "cost.ap" || spec.cost_key === "cost.ap_and_rp") && store.state.view?.status.action_points === 0;
  const code = VERB_CODES[spec.id];
  return (
    <button
      type="button"
      class={`act${recommended ? " is-recommended" : ""}${note ? " has-note" : ""}`}
      data-unpaid={unpaid ? "true" : undefined}
      data-testid={`action-${spec.id}`}
      data-disabled={disabled ? "true" : "false"}
      disabled={disabled}
      aria-keyshortcuts={spec.id === "advance_generation" ? "Enter" : code?.replace("Digit", "")}
      onClick={() => store.act(spec)}
    >
      <span class="act-label">{t(`verb.${spec.id}`)}</span>
      {children ?? <Cost spec={spec} />}
      {note && <span class="act-note">{note}</span>}
    </button>
  );
}

/**
 * The points of this generation: how many are left of how many, and what the others went on.
 * The undo stands beside it where the Earth's dossier, which has its own, is not in sight.
 */
function Budget({ view, store, undo }: { view: ViewState; store: Store; undo: boolean }) {
  const { action_points: left, max_action_points: of } = view.status;
  const spent = view.generation_log.filter((entry) => entry.cost_key?.startsWith("cost.ap") || entry.cost_key === "cost.all_ap");
  const canUndo = store.state.undo.available && !store.state.busy && !store.state.pendingDoctrine;
  return (
    <div class="budget" data-testid="budget" data-left={left}>
      <p class="budget-left">
        <span>
          <Rich k="budget.left" params={{ left, of }} />
        </span>
        <span class="pips" aria-hidden="true">
          {Array.from({ length: of }, (_, index) => (
            <i key={index} class={index < left ? "pip is-on" : "pip"} />
          ))}
        </span>
      </p>
      {spent.length > 0 && (
        <div class="budget-spent">
          <span>
            {t("budget.spent")}{" "}
            {spent.map((entry, index) => (
              <span key={index}>
                {index > 0 && "; "}
                <EngineText english={entry.summary} textKey={entry.summary_key} params={entry.summary_params} />
              </span>
            ))}
          </span>
          {undo && (
            <button type="button" class="quiet-link" data-testid="budget-undo" disabled={!canUndo} onClick={() => void store.undoLastAction()}>
              {t("budget.undo")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** What a talk with the Earth is for, in the numbers of this moment. */
function outreachNote(view: ViewState, spec: ActionSpec): string {
  if (spec.support_gain === undefined) return t("verb.outreach_note_plain");
  if (spec.support_gain === 0) return t("verb.outreach_note_full");
  const support = Math.round(view.status.public_support);
  return t("verb.outreach_note", { support, after: Math.min(100, support + spec.support_gain) });
}

/** Whether there is anything to research, said on the button that leads there. */
function ResearchState({ view }: { view: ViewState }) {
  const ready = researchBoard(view).ready.length;
  return <span class="act-cost">{ready > 0 ? t("verb.research_ready", { count: ready }) : t("verb.research_wait")}</span>;
}

/** The star's tab before a star is chosen. */
function NoStar({ store }: { store: Store }) {
  return (
    <>
      <h1 class="dossier-name">{t("tab.star")}</h1>
      <p class="dossier-text">{t("tab.no_star")}</p>
      <button type="button" class="act is-recommended" data-testid="star-list" onClick={() => store.openSheet("stars")}>
        <span class="act-label">{t("tab.star_list")}</span>
      </button>
    </>
  );
}

function Verbs({ view, store, selected, tab }: { view: ViewState; store: Store; selected: StarSystem | null; tab: "star" | "earth" | undefined }) {
  const atEarth = tab === "earth";
  if (view.game_over) {
    return (
      <footer class="dossier-actions" data-fit>
        <p class="dossier-text">
          {t("over.title")}{" "}
          <EngineText english={view.game_over_reason} textKey={view.game_over_reason_key} params={view.game_over_reason_params} />
        </p>
        <button type="button" class="act" disabled={store.state.busy} onClick={() => void store.openSummary()}>
          <span class="act-label">{t("over.report")}</span>
        </button>
        <button type="button" class="act" disabled={store.state.busy} onClick={() => store.backToStart()}>
          <span class="act-label">{t("over.new_game")}</span>
        </button>
      </footer>
    );
  }
  const recommended = recommendedVerb(view, selected?.name ?? null);
  const offered = (ids: readonly ActionId[]): ActionSpec[] =>
    ids.map((id) => specOf(view, id)).filter((spec): spec is ActionSpec => spec !== null);
  // With a star selected the foot holds what can be done at that star: a verb the engine
  // would refuse there is left out (its picker lists where it may go), and so is one that
  // has nothing to do with this star. With no star selected every verb on offer is listed.
  const concerns = (spec: ActionSpec): boolean => {
    // On Earth's tab a chosen star is out of sight: what would act on it waits on its own tab.
    if (atEarth && store.state.selectedSystem) return !spec.needs.includes("system");
    if (!selected) return true;
    if (spec.id === "defend") return view.threats.some((threat) => threat.source === selected.name);
    if (spec.id === "consult_advisor") return false;
    return !spec.needs.includes("system") || store.eligibleSystems(spec).includes(selected.name);
  };
  const handover = specOf(view, "advance_generation");
  return (
    <footer class="dossier-actions" data-fit>
      <Budget view={view} store={store} undo={selected !== null && !atEarth} />
      {[...offered(STAR_VERBS), ...offered(SITUATIONAL_VERBS)].filter(concerns).map((spec) => (
        <Verb key={spec.id} spec={spec} store={store} recommended={recommended === spec.id} />
      ))}
      {/* On a phone the Earth has a tab of its own, and its verbs leave the star's tab to the star. */}
      {(tab === "star" ? [] : offered(PROGRAMME_VERBS)).map((spec) =>
        spec.id === "research_tech" ? (
          <Verb key={spec.id} spec={spec} store={store} recommended={false}>
            <ResearchState view={view} />
          </Verb>
        ) : (
          <Verb key={spec.id} spec={spec} store={store} recommended={false} note={outreachNote(view, spec)} />
        ),
      )}
      {handover && <Verb spec={handover} store={store} recommended={recommended === "advance_generation"} />}
    </footer>
  );
}

/* ---------------------------------------------------------------- the region */

/** A name longer than this is set a size smaller, so it does not break inside a word. */
const LONG_NAME = 10;

/** `only` names the one subject a tab of the compact layout is about. */
export function Dossier({ view, store, only }: { view: ViewState; store: Store; only?: "star" | "earth" }) {
  const name = only === "earth" ? null : store.state.selectedSystem;
  const system = (name && view.systems.find((candidate) => candidate.name === name)) || null;
  return (
    <aside
      class="dossier"
      data-testid="region-dossier"
      data-system={system?.name ?? ""}
      data-long-name={system && starText(system.name).length > LONG_NAME ? "true" : "false"}
      aria-label={t("dossier.region")}
    >
      <div class="dossier-scroll" tabIndex={-1} data-fit>
        {system ? (
          <StarDossier view={view} system={system} store={store} />
        ) : only === "star" ? (
          <NoStar store={store} />
        ) : (
          <ProgrammeDossier view={view} store={store} />
        )}
      </div>
      {(system || only !== "star") && <Verbs view={view} store={store} selected={system} tab={only} />}
    </aside>
  );
}
