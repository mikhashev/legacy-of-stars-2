/**
 * The sheets (GDD 8.3): technology, journal, programme, stars, saves, settings, glossary and
 * help. A sheet opens over the sky on the same scrim as the dossier, without a frame, and
 * the sky stays visible beside it; one sheet is open at a time, and Escape puts it away.
 *
 * i18n-keys: programme.*, help.hint.*, help.assumed.*, keys.*, key.*, stat.*, nav.*, sheet.*
 */
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { affordabilityOf } from "../affordability";
import { referenceKnown, withPeople } from "../engineText";
import { LANGUAGES, type Lang, formatNumber, formatYear, getLang, glossaryEntries, hasKey, setLang, t } from "../i18n/index";
import { lastChangeObservation } from "../messageFate";
import { exportSave, importSaveFile, listSaves, loadSaveText, type SaveMeta } from "../saves";
import type { SheetName, Store } from "../store";
import type { GameEvent, Technology, ViewState } from "../types";
import { KEY_ROWS } from "./keys";
import { yearOfGeneration } from "./ribbonModel";
import { EngineText, Person, Rich, Star, Verbatim, distanceParams, firstKey, wholeDistanceParams } from "./text";

/* ---------------------------------------------------------------- the frame */

function Sheet({
  name,
  store,
  closeTestid,
  children,
}: {
  name: SheetName;
  store: Store;
  closeTestid?: string;
  children: ComponentChildren;
}) {
  const panel = useRef<HTMLElement>(null);
  // Keyboard focus moves into the sheet when it opens, so Tab walks its controls first.
  useEffect(() => {
    panel.current?.focus();
  }, []);
  const title = t(`sheet.${name}.title`);
  return (
    <aside class="sheet" data-testid={`sheet-${name}`} role="dialog" aria-label={title} tabIndex={-1} ref={panel}>
      <header class="sheet-head">
        <h2 class="sheet-title">{title}</h2>
        <button type="button" class="quiet-link" data-testid={closeTestid ?? "sheet-close"} onClick={() => store.closeSheet()}>
          {t("sheet.close")}
        </button>
      </header>
      <div class="sheet-body" data-fit>
        {children}
      </div>
    </aside>
  );
}

function Part({ title, children }: { title: string; children: ComponentChildren }) {
  return (
    <section class="sheet-part">
      <h3 class="section-label">{title}</h3>
      {children}
    </section>
  );
}

/* ---------------------------------------------------------------- technology */

/** A technology's name: the catalogue's by id, else the engine's English. */
function TechName({ tech }: { tech: Pick<Technology, "id" | "name"> }) {
  const known = firstKey([`tech.${tech.id}.name`]);
  return known ? <>{known}</> : <span data-i18n-fallback>{tech.name}</span>;
}

function TechnologySheet({ view, store }: { view: ViewState; store: Store }) {
  const points = view.status.research_points;
  const tiers = [...new Set(view.technologies.available.map((tech) => tech.tier))].sort((a, b) => a - b);
  const busy = store.state.busy || store.state.pendingDoctrine !== null;
  return (
    <Sheet name="technology" store={store} closeTestid="dialog-close">
      <p class="sheet-lead">
        <Rich
          k="technology.points"
          params={{ points, income: formatNumber(view.status.passive_rp, { digits: 1 }) }}
        />
      </p>
      {/* The research picker of the old interface lives here, under its old test ids. */}
      <div data-testid="dialog">
        {tiers.length === 0 && <p class="sheet-text">{t("technology.none")}</p>}
        {tiers.map((tier) => {
          // Affordable first, then by cost: what can be acted on now is read first.
          const sorted = view.technologies.available
            .filter((tech) => tech.tier === tier)
            .sort((a, b) => Number(affordabilityOf(b.cost, points)) - Number(affordabilityOf(a.cost, points)) || a.cost - b.cost);
          return (
            <Part key={tier} title={t("technology.tier", { tier })}>
              <ul class="choice-list">
                {sorted.map((tech) => {
                  const affordable = affordabilityOf(tech.cost, points);
                  const description = firstKey([`tech.${tech.id}.description`]);
                  return (
                    <li key={tech.id}>
                      {/* Never disabled for cost: the engine decides what may be researched, and
                          the real cost moves with the director's skill. The marker is a reading
                          aid computed from the listed cost. */}
                      <button
                        type="button"
                        class="choice"
                        data-testid="dialog-option"
                        data-value={tech.id}
                        data-affordable={affordable ? "true" : "false"}
                        disabled={busy}
                        onClick={() => store.researchTech(tech.id)}
                      >
                        <span class="choice-head">
                          <span class="choice-name">
                            <TechName tech={tech} />
                          </span>
                          <span class="choice-cost">{t("technology.cost", { cost: tech.cost })}</span>
                        </span>
                        <span class="choice-text">
                          {description ?? <span data-i18n-fallback>{tech.description}</span>}
                        </span>
                        {tech.year_context && (
                          <EngineText
                            class="choice-note"
                            english={tech.year_context}
                            textKey={tech.year_context_key}
                            params={tech.year_context_params}
                          />
                        )}
                        <span class="choice-note" data-tone={affordable ? "ready" : "quiet"}>
                          {affordable ? t("technology.affordable") : t("technology.short", { missing: tech.cost - points })}
                        </span>
                        {tech.locked && (
                          <span class="choice-note" data-tone="locked">
                            {t("technology.locked")}{" "}
                            <EngineText english={tech.locked} textKey={tech.locked_key} params={tech.locked_params} />
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Part>
          );
        })}
      </div>
      {view.active_doctrines.length > 0 && (
        <Part title={t("technology.doctrines")}>
          <ul class="plain-list">
            {view.active_doctrines.map((name, index) => {
              // The engine's id of a doctrine in force is `<technology id>.<option index>`.
              const [tech, option] = (view.active_doctrine_ids?.[index] ?? "").split(".");
              const known = tech && option ? firstKey([`doctrine.${tech}.option.${option}.name`]) : null;
              return <li key={name}>{known ?? <span data-i18n-fallback>{name}</span>}</li>;
            })}
          </ul>
        </Part>
      )}
      <Part title={t("technology.researched", { count: view.technologies.researched.length })}>
        <ul class="plain-list is-inline">
          {view.technologies.researched.map((id) => (
            <li key={id}>{firstKey([`tech.${id}.name`]) ?? <Verbatim>{id.replace(/_/g, " ")}</Verbatim>}</li>
          ))}
        </ul>
      </Part>
    </Sheet>
  );
}

/* ---------------------------------------------------------------- journal */

/** One event as a journal line: by its reference, by its kind and data, or as the engine wrote it. */
function JournalLine({ event, view }: { event: GameEvent; view: ViewState }) {
  if (referenceKnown(event.text_key, event.text_params)) {
    return <Rich k={event.text_key} {...(event.text_params ? { params: withPeople(event.text_params) } : {})} />;
  }
  switch (event.kind) {
    case "generation_start":
      return <>{t("journal.generation_start", { year: event.data.year, generation: event.generation })}</>;
    case "system_discovered":
      return <Rich k="journal.system_discovered" params={{ star: event.data.system, ...distanceParams(event.data.distance) }} />;
    case "response_received": {
      const known = event.data.template_id && hasKey(event.data.template_id);
      return (
        <>
          {t(event.data.first ? "journal.first_reply" : "journal.reply", { star: event.data.system })}{" "}
          {known ? (
            <q>{t(event.data.template_id ?? "", event.data.params)}</q>
          ) : (
            <q data-i18n-fallback>{event.data.text}</q>
          )}
        </>
      );
    }
    case "attack_warning":
      return (
        <Rich
          k="journal.attack_warning"
          params={{ star: event.data.system, year: yearOfGeneration(view, event.data.arrival_gen), generations: event.data.eta }}
        />
      );
    case "attack_resolved":
      return (
        <>
          {t("journal.attack_resolved", {
            star: event.data.system,
            support: event.data.support_loss,
            funding: event.data.funding_loss,
          })}
        </>
      );
    case "sky_change":
      return (
        <>{t("journal.sky_change", { star: event.data.system, year: event.data.observed_year, change: event.data.change })}</>
      );
    case "info_attack":
      return <>{t("journal.info_attack", { star: event.data.system })}</>;
    case "fermi_evidence":
      return (
        <>
          <Rich k="journal.fermi_evidence" params={{ amount: event.data.amount, total: event.data.total }} />{" "}
          <EngineText english={event.data.reason} textKey={event.data.reason_key} params={event.data.reason_params} />
        </>
      );
    case "game_over":
      return (
        <>
          {t("over.title")}{" "}
          <EngineText english={event.data.reason} textKey={event.data.reason_key} params={event.data.reason_params} />
        </>
      );
    case "achievement": {
      const known = event.data.id ? firstKey([`achievement.${event.data.id}.name`, `achievement.${event.data.id}`]) : null;
      return (
        <>
          {t("journal.achievement")} {known ?? <span data-i18n-fallback>{event.data.name}</span>}
        </>
      );
    }
    default:
      return <EngineText english={event.text} textKey={event.text_key} params={event.text_params} />;
  }
}

function JournalSheet({ view, store }: { view: ViewState; store: Store }) {
  const ordered = [...store.state.events].reverse();
  return (
    <Sheet name="journal" store={store}>
      {ordered.length === 0 ? (
        <p class="sheet-text">{t("journal.empty")}</p>
      ) : (
        <ol class="log journal">
          {ordered.map((event, index) => (
            <li key={index} class="log-row" data-kind={event.kind}>
              <time>{formatYear(yearOfGeneration(view, event.generation))}</time>
              <span class="log-body">
                <JournalLine event={event} view={view} />
              </span>
            </li>
          ))}
        </ol>
      )}
    </Sheet>
  );
}

/* ---------------------------------------------------------------- programme */

/** Statistics the player can check against what was seen; the rest of `stats` is the engine's bookkeeping. */
const SHOWN_STATS = [
  "messages_sent",
  "responses_received",
  "systems_discovered",
  "techs_researched",
  "swan_songs_found",
  "events_resolved",
  "attacks_survived",
  "attacks_landed",
] as const;

function Figure({ k, value, children }: { k: string; value: ComponentChildren; children?: ComponentChildren }) {
  return (
    <div class="figure">
      <dt>
        <Rich k={`programme.${k}`} />
      </dt>
      <dd>{value}</dd>
      <p class="figure-note">{children ?? <Rich k={`programme.${k}_note`} />}</p>
    </div>
  );
}

function percent(value: number, digits = 0): string {
  return t("unit.percent", { value: formatNumber(value, { digits }) });
}

function ProgrammeSheet({ view, store }: { view: ViewState; store: Store }) {
  const status = view.status;
  const director = view.director;
  const evidence = view.fermi_evidence;
  const traits = director.traits.map((name, index) => {
    const id = director.trait_ids?.[index];
    return { name, known: id ? firstKey([`trait.${id}`, `trait.${id}.name`]) : null };
  });
  return (
    <Sheet name="programme" store={store}>
      <Part title={t("programme.director")}>
        <p class="sheet-lead">
          <Person name={director.name} />
        </p>
        <p class="sheet-text">
          {traits.length === 0
            ? t("programme.no_traits")
            : traits.map((trait, index) => (
                <span key={trait.name}>
                  {index > 0 && ", "}
                  {trait.known ?? <span data-i18n-fallback>{trait.name}</span>}
                </span>
              ))}
        </p>
        <p class="sheet-facts">
          {t("programme.skills", {
            diplomacy: Math.round(director.skills.diplomacy * 100),
            science: Math.round(director.skills.science * 100),
            administration: Math.round(director.skills.administration * 100),
          })}
        </p>
      </Part>

      <Part title={t("programme.figures")}>
        <dl class="figures">
          <Figure k="action_points" value={t("programme.of", { value: status.action_points, of: status.max_action_points })} />
          <Figure k="funding" value={percent(status.funding)} />
          <Figure k="support" value={percent(status.public_support)} />
          <Figure
            k="research_points"
            value={t("programme.research_points_value", { points: status.research_points, income: formatNumber(status.passive_rp, { digits: 1 }) })}
          />
          <Figure k="knowledge_base" value={percent(status.knowledge_base)} />
          <Figure k="tech_level" value={formatNumber(status.tech_level)} />
          <Figure k="leakage" value={<Rich k="unit.light_years" params={wholeDistanceParams(status.broadcast_radius)} />} />
          <Figure
            k="reach"
            value={
              view.catalog.reach_ly === null ? t("programme.reach_all") : <Rich k="unit.light_years" params={wholeDistanceParams(view.catalog.reach_ly)} />
            }
          />
          <Figure k="stars" value={t("programme.of", { value: view.catalog.known, of: view.catalog.total })}>
            {t("programme.stars_note", { chance: Math.round(view.catalog.discovery_chance * 100), within: view.catalog.within_reach })}
          </Figure>
          <Figure k="contacts" value={t("programme.of", { value: view.contacts, of: view.contacts_goal })}>
            {t("programme.contacts_note", { goal: view.contacts_goal })}
          </Figure>
          <Figure k="fermi" value={t("programme.of", { value: evidence.total, of: evidence.goal })}>
            <Rich k="programme.fermi_note" params={{ goal: evidence.goal }} />
          </Figure>
          <Figure k="self_destruct" value={percent(status.self_destruct_risk * 100, 1)} />
          <Figure k="ecological" value={percent(status.ecological_risk * 100, 1)} />
          <Figure
            k="integration"
            value={
              <>
                {percent(status.integration_level * 100)}{" "}
                <EngineText
                  class="figure-status"
                  english={status.integration_status}
                  textKey={status.integration_status_key}
                  params={status.integration_status_params}
                />
              </>
            }
          />
        </dl>
      </Part>

      <Part title={t("programme.effects")}>
        {view.active_effects.length === 0 ? (
          <p class="sheet-text">{t("programme.effects_none")}</p>
        ) : (
          <ul class="plain-list">
            {view.active_effects.map((effect, index) => {
              const ref = view.effect_keys?.[index];
              return (
                <li key={effect}>
                  <EngineText english={effect} textKey={ref?.key} params={ref?.params} />
                </li>
              );
            })}
          </ul>
        )}
        {view.genesis.unlocked && (
          <p class="sheet-text sheet-pre">
            <EngineText english={view.genesis.summary} textKey={view.genesis.summary_key} params={view.genesis.summary_params} />
          </p>
        )}
      </Part>

      <Part title={t("programme.achievements", { count: view.achievements.length })}>
        {view.achievements.length === 0 ? (
          <p class="sheet-text">{t("programme.achievements_none")}</p>
        ) : (
          <ul class="plain-list">
            {view.achievements.map((name, index) => {
              const id = view.achievement_ids?.[index];
              const known = id ? firstKey([`achievement.${id}.name`, `achievement.${id}`]) : null;
              return <li key={name}>{known ?? <span data-i18n-fallback>{name}</span>}</li>;
            })}
          </ul>
        )}
      </Part>

      <Part title={t("programme.statistics")}>
        <dl class="stats">
          {SHOWN_STATS.filter((key) => key in view.stats).map((key) => (
            <div key={key}>
              <dt>{t(`stat.${key}`)}</dt>
              <dd>{formatNumber(view.stats[key] ?? 0)}</dd>
            </div>
          ))}
        </dl>
      </Part>
    </Sheet>
  );
}

/* ---------------------------------------------------------------- stars */

function StarsSheet({ view, store }: { view: ViewState; store: Store }) {
  const selected = store.state.selectedSystem;
  const ordered = [...view.systems].sort((a, b) => a.distance - b.distance);
  return (
    <Sheet name="stars" store={store}>
      <p class="sheet-text">
        {t("stars.lead", { known: view.catalog.known, total: view.catalog.total })}
      </p>
      {ordered.length === 0 ? (
        <p class="sheet-text">{t("stars.none")}</p>
      ) : (
        <ul class="choice-list">
          {ordered.map((system) => {
            const lastChange = lastChangeObservation(system.observations);
            return (
              <li key={system.name}>
                <button
                  type="button"
                  class="choice"
                  data-system={system.name}
                  aria-current={system.name === selected ? "true" : undefined}
                  onClick={() => store.selectSystem(system.name)}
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
                    {t("stars.as_of", { year: system.observed_year })} &middot;{" "}
                    {t("stars.knowledge", { value: Math.round(system.knowledge) })}
                    {lastChange && <> &middot; {t("dossier.last_change", { year: lastChange.year })}</>}
                  </span>
                  {(system.messages_sent.length > 0 || system.responses.length > 0 || system.is_seeded) && (
                    <span class="choice-note">
                      {t("stars.letters", { sent: system.messages_sent.length, replies: system.responses.length })}
                      {system.is_seeded && <> &middot; {t("stars.seeded")}</>}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Sheet>
  );
}

/* ---------------------------------------------------------------- saves */

function savedAt(iso: string): string {
  return iso ? iso.replace("T", " ").slice(0, 16) : "";
}

/** The saved games of this browser, as a list to load from; shared with the title screen. */
export function SaveList({ store, saves, onMissing }: { store: Store; saves: SaveMeta[]; onMissing: () => void }) {
  const load = (meta: SaveMeta): void => {
    const text = loadSaveText(meta.key);
    if (!text) {
      store.showToast("toast.save_unreadable");
      onMissing();
      return;
    }
    void store.loadFromText(text);
  };
  if (saves.length === 0) return <p class="sheet-text">{t("saves.none")}</p>;
  return (
    <ul class="choice-list">
      {saves.map((meta) => (
        <li key={meta.key}>
          <button type="button" class="choice" disabled={store.state.busy} onClick={() => load(meta)}>
            <span class="choice-head">
              <span class="choice-name" data-verbatim>
                {meta.label}
              </span>
              <span class="choice-cost" data-verbatim>
                {savedAt(meta.savedAt)}
              </span>
            </span>
            <span class="choice-note">
              {t("saves.meta", { generation: meta.generation, year: meta.year, finished: meta.gameOver ? "yes" : "no" })}
              {meta.director && (
                <>
                  {" "}
                  &middot; <Person name={meta.director} />
                </>
              )}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** "Import a save file": the visible button and the hidden input it presses. */
export function ImportButton({ store, testid }: { store: Store; testid?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const read = async (file: File): Promise<void> => {
    try {
      await store.loadFromText(await importSaveFile(file));
    } catch (error) {
      store.showToast("toast.file_unreadable", { reason: error instanceof Error ? error.message : String(error) });
    }
  };
  return (
    <>
      <button type="button" class="plain-button" disabled={store.state.busy} onClick={() => input.current?.click()}>
        {t("saves.import")}
      </button>
      <input
        ref={input}
        type="file"
        data-testid={testid}
        accept="application/json,.json"
        hidden
        onChange={(event) => {
          const target = event.target as HTMLInputElement;
          const file = target.files?.[0];
          target.value = "";
          if (file) void read(file);
        }}
      />
    </>
  );
}

function SavesSheet({ view, store }: { view: ViewState; store: Store }) {
  const [label, setLabel] = useState("");
  const [saves, setSaves] = useState<SaveMeta[]>(() => listSaves());
  const refresh = (): void => setSaves(listSaves());
  const defaultLabel = t("saves.default_label", { generation: view.generation, year: view.year });

  const save = async (): Promise<void> => {
    await store.manualSave(label.trim() || defaultLabel);
    refresh();
  };

  const download = async (): Promise<void> => {
    // `exportSave()` goes straight to the bridge: without this catch a worker failure would
    // be an unhandled rejection and the button would look as if it did nothing.
    try {
      exportSave(await store.exportSave(), `legacy-of-stars-gen${view.generation}.json`);
    } catch (error) {
      store.showToast("toast.export_failed", { reason: error instanceof Error ? error.message : String(error) });
    }
  };

  return (
    <Sheet name="saves" store={store}>
      <Part title={t("saves.save")}>
        <div class="field-row">
          <input
            type="text"
            class="field"
            aria-label={t("saves.name")}
            placeholder={defaultLabel}
            value={label}
            onInput={(event) => setLabel((event.target as HTMLInputElement).value)}
          />
          <button type="button" class="plain-button" onClick={() => void save()}>
            {t("saves.save_button")}
          </button>
        </div>
        <button type="button" class="plain-button" onClick={() => void download()}>
          {t("saves.export")}
        </button>
        <p class="sheet-note">{t("saves.where")}</p>
      </Part>
      <Part title={t("saves.load")}>
        <SaveList store={store} saves={saves} onMissing={refresh} />
        <ImportButton store={store} />
      </Part>
      <Part title={t("saves.leave")}>
        <div class="button-row">
          <button type="button" class="plain-button" onClick={() => void store.openSummary()}>
            {t("over.report")}
          </button>
          <button type="button" class="plain-button" onClick={() => store.backToStart()}>
            {t("saves.to_title")}
          </button>
        </div>
      </Part>
    </Sheet>
  );
}

/* ---------------------------------------------------------------- settings */

/** Each language under its own name, whatever language the interface is in. */
export const LANGUAGE_NAMES: Record<Lang, string> = { en: "English", ru: "Русский" };

/** The settings every screen shares; the title screen draws the same controls. */
export function SettingsControls({ store }: { store: Store }) {
  const lang = getLang();
  const current: Lang = lang === "xx" ? "en" : lang;
  const next = LANGUAGES[(LANGUAGES.indexOf(current) + 1) % LANGUAGES.length] ?? current;
  const state = store.state;
  const volume = Math.round(state.volume * 100);
  return (
    <div class="settings">
      <div class="setting">
        <span class="setting-label" id="setting-language-label">
          {t("settings.language")}
        </span>
        <button
          type="button"
          class="setting-switch"
          data-testid="setting-language"
          data-value={current}
          aria-labelledby="setting-language-label"
          onClick={() => setLang(next)}
        >
          {LANGUAGES.map((code) => (
            <span key={code} class={code === current ? "is-on" : undefined} lang={code} data-verbatim>
              {LANGUAGE_NAMES[code]}
            </span>
          ))}
        </button>
      </div>
      <div class="setting">
        <label class="setting-label" for="setting-volume">
          {t("settings.volume")}
        </label>
        <input
          id="setting-volume"
          class="setting-range"
          type="range"
          min={0}
          max={100}
          step={5}
          value={volume}
          data-testid="setting-volume"
          onInput={(event) => store.setVolume(Number((event.target as HTMLInputElement).value) / 100)}
        />
        <span class="setting-value">{t("unit.percent", { value: volume })}</span>
      </div>
      <div class="setting">
        <span class="setting-label" id="setting-effects-label">
          {t("settings.effects")}
        </span>
        <button
          type="button"
          class="setting-switch"
          data-testid="setting-effects"
          data-value={state.reduceEffects ? "reduced" : "full"}
          aria-labelledby="setting-effects-label"
          aria-pressed={state.reduceEffects}
          onClick={() => store.toggleReduceEffects()}
        >
          <span class={state.reduceEffects ? undefined : "is-on"}>{t("settings.effects_full")}</span>
          <span class={state.reduceEffects ? "is-on" : undefined}>{t("settings.effects_reduced")}</span>
        </button>
      </div>
      <p class="sheet-note">{t("settings.effects_note")}</p>
      <div class="setting">
        <span class="setting-label" id="setting-hints-label">
          {t("settings.hints")}
        </span>
        <button
          type="button"
          class="setting-switch"
          data-testid="setting-hints"
          data-value={state.hintsOff ? "off" : "on"}
          aria-labelledby="setting-hints-label"
          aria-pressed={!state.hintsOff}
          onClick={() => store.setHintsOff(!state.hintsOff)}
        >
          <span class={state.hintsOff ? undefined : "is-on"}>{t("settings.on")}</span>
          <span class={state.hintsOff ? "is-on" : undefined}>{t("settings.off")}</span>
        </button>
      </div>
      <button type="button" class="plain-button" onClick={() => store.resetHints()}>
        {t("settings.hints_again")}
      </button>
    </div>
  );
}

function SettingsSheet({ store }: { store: Store }) {
  return (
    <Sheet name="settings" store={store}>
      <SettingsControls store={store} />
    </Sheet>
  );
}

/* ---------------------------------------------------------------- glossary */

function GlossarySheet({ store }: { store: Store }) {
  const [query, setQuery] = useState("");
  const lang = getLang();
  const formsLang: Lang = lang === "xx" ? "en" : lang;
  const wanted = query.trim().toLocaleLowerCase();
  const entries = glossaryEntries()
    .map((entry) => ({ entry, title: t(entry.title), text: t(entry.text) }))
    .filter(
      ({ entry, title, text }) =>
        wanted === "" ||
        title.toLocaleLowerCase().includes(wanted) ||
        text.toLocaleLowerCase().includes(wanted) ||
        (entry.forms[formsLang] ?? []).some((form) => form.toLocaleLowerCase().includes(wanted)),
    )
    .sort((a, b) => a.title.localeCompare(b.title, formsLang));
  return (
    <Sheet name="glossary" store={store}>
      <input
        type="search"
        class="field"
        data-testid="glossary-search"
        aria-label={t("terms.search")}
        placeholder={t("terms.search")}
        value={query}
        onInput={(event) => setQuery((event.target as HTMLInputElement).value)}
      />
      {entries.length === 0 ? (
        <p class="sheet-text">{t("terms.nothing")}</p>
      ) : (
        <dl class="glossary">
          {entries.map(({ entry, title, text }) => (
            <div key={entry.id} data-testid="glossary-entry" data-term={entry.id}>
              <dt>{title}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      )}
    </Sheet>
  );
}

/* ---------------------------------------------------------------- help */

const HELP_HINTS = ["observed", "reply_window", "handover", "silence"] as const;
const HELP_SIMPLIFIED = ["quiet", "speeds", "forest", "lean"] as const;

function HelpSheet({ store }: { store: Store }) {
  return (
    <Sheet name="help" store={store}>
      <Part title={t("help.idea")}>
        <p class="sheet-text">
          <Rich k="pitch.text" />
        </p>
      </Part>
      <Part title={t("help.screen")}>
        <ul class="plain-list">
          <li>
            <Rich k="help.screen_status" />
          </li>
          <li>
            <Rich k="help.screen_dossier" />
          </li>
          <li>
            <Rich k="help.screen_ribbon" />
          </li>
          <li>
            <Rich k="help.screen_sky" />
          </li>
        </ul>
      </Part>
      <Part title={t("help.remember")}>
        <ul class="plain-list">
          {HELP_HINTS.map((id) => (
            <li key={id}>
              <Rich k={`help.hint.${id}`} />
            </li>
          ))}
        </ul>
      </Part>
      <Part title={t("help.keys")}>
        <dl class="keys">
          {KEY_ROWS.map((row) => (
            <div key={row.id}>
              <dt>
                {row.keys.map((key, index) => (
                  <span key={key}>
                    {index > 0 && " "}
                    <kbd>{key.startsWith("key.") ? t(key) : <Verbatim>{key}</Verbatim>}</kbd>
                  </span>
                ))}
              </dt>
              <dd>{t(`keys.${row.id}`)}</dd>
            </div>
          ))}
        </dl>
        <p class="sheet-note">{t("help.keys_note")}</p>
      </Part>
      <Part title={t("help.assumed")}>
        <p class="sheet-text">
          <Rich k="assumption.line" />
        </p>
        <ul class="plain-list">
          {HELP_SIMPLIFIED.map((id) => (
            <li key={id}>
              <Rich k={`help.assumed.${id}`} />
            </li>
          ))}
        </ul>
      </Part>
      <Part title={t("help.saves")}>
        <p class="sheet-text">{t("saves.where")}</p>
      </Part>
    </Sheet>
  );
}

/* ---------------------------------------------------------------- the switch */

/** The open sheet, if any. `view` is null on the title screen, where only three sheets exist. */
export function Sheets({ view, store }: { view: ViewState | null; store: Store }) {
  const name = store.state.sheet;
  if (name === "help") return <HelpSheet store={store} />;
  if (name === "settings") return <SettingsSheet store={store} />;
  if (name === "glossary") return <GlossarySheet store={store} />;
  if (!view) return null;
  if (name === "technology") return <TechnologySheet view={view} store={store} />;
  if (name === "journal") return <JournalSheet view={view} store={store} />;
  if (name === "programme") return <ProgrammeSheet view={view} store={store} />;
  if (name === "stars") return <StarsSheet view={view} store={store} />;
  if (name === "saves") return <SavesSheet view={view} store={store} />;
  return null;
}
