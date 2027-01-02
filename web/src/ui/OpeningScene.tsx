/**
 * The first minute (DEMO_PLAN 3.1, GDD 10): 15 August 1977, the Big Ear printout, and one
 * decision whose answer nobody alive will see. Shown while `wow.decided` is false, then the
 * page that says what was done. The cost in time is stated in the engine's own generations.
 */
import { useEffect, useRef, useState } from "preact/hooks";
import { formatNumber, hasKey, t } from "../i18n/index";
import type { Store } from "../store";
import type { PerformData, ViewState } from "../types";
import { YEARS_PER_GENERATION, yearOfGeneration } from "./ribbonModel";
import { PRINTOUT } from "./StartScreen";
import { EngineText, Rich } from "./text";
import { Toast } from "./Toast";

type ComposerStep = "choices" | "standard" | "custom" | "draft";

/** The engine truncates a custom reply here (`web_api.WOW_MESSAGE_LIMIT`). */
const MESSAGE_LIMIT = 500;
/** What the engine sends when it is given no text (`DEFAULT_REPLY_MESSAGE`). */
const STANDARD_REPLY_KEY = "wow.standard_reply";
/** What the engine grants at once for each choice (`_do_wow_reply`, `_do_wow_silent`). */
const REPLY_RESEARCH_POINTS = 100;
const REPLY_SUPPORT_POINTS = 10;
const SILENT_DAMAGE_REDUCTION = 15;
const SOURCE_DISTANCE_LY = 1800;
/**
 * The generations our reply lands in and an answer can first be back in, as the engine has
 * them (`src/wow_signal_event.py`): it leaves in generation 1, so n generations of travel end
 * in generation 1 + n.
 */
const REPLY_LANDS_GENERATION = 1 + Math.ceil(SOURCE_DISTANCE_LY / YEARS_PER_GENERATION);
const ANSWER_BACK_GENERATION = 1 + Math.ceil((2 * SOURCE_DISTANCE_LY) / YEARS_PER_GENERATION);

function Printout() {
  return (
    <figure class="printout">
      <div class="printout-strip" aria-hidden="true" data-verbatim>
        {PRINTOUT.map((character) => (
          <span key={character}>{character}</span>
        ))}
      </div>
      <figcaption>
        <span class="printout-wow">{t("opening.wow")}</span>
        <span class="printout-caption">
          <Rich k="opening.printout" />
        </span>
      </figcaption>
    </figure>
  );
}

function Result({ view, store }: { view: ViewState; store: Store }) {
  const result = store.state.wowResult;
  const begin = useRef<HTMLButtonElement>(null);
  // The button that was pressed is gone with the decision: the keyboard moves on to the next one.
  useEffect(() => {
    begin.current?.focus({ preventScroll: true });
  }, []);
  if (!result) return null;
  const replied = view.wow.replied;
  const data = (result.data ?? {}) as Partial<PerformData["wow_reply"]>;
  // The whole stored reply, so a player who wrote 500 characters can check what Earth said.
  const sent = typeof data.message_full === "string" ? data.message_full : "";
  const standard = data.template_id !== undefined && hasKey(data.template_id);
  return (
    <main class="opening" data-step="result">
      <div class="opening-column">
        <p class="eyebrow">{t("opening.result_date")}</p>
        <h1 class="opening-title">{t(replied ? "opening.replied" : "opening.silent")}</h1>
        {replied && data.arrival_gen !== undefined && data.response_gen !== undefined ? (
          <p class="asof">
            {t("opening.replied_when", {
              lands: data.arrival_gen,
              lands_year: yearOfGeneration(view, data.arrival_gen),
              back: data.response_gen,
              back_year: yearOfGeneration(view, data.response_gen),
            })}
          </p>
        ) : (
          <p class="asof">{t("opening.silent_when")}</p>
        )}
        <EngineText class="scene-text scene-pre" english={result.message} textKey={result.message_key} params={result.message_params} />
        {replied && sent && (
          <>
            <h2 class="section-label">{t("opening.sent_in_full")}</h2>
            {standard ? (
              <blockquote class="scene-quote">{t(data.template_id ?? "", data.params)}</blockquote>
            ) : (
              <blockquote class="scene-quote" data-verbatim>
                {sent}
              </blockquote>
            )}
          </>
        )}
        <div class="scene-actions">
          <button type="button" class="act is-recommended" data-testid="opening-begin" ref={begin} onClick={() => store.enterMain()}>
            <span class="act-label">{t("opening.begin")}</span>
            <span class="act-cost">{t("status.generation", { generation: view.generation })}</span>
          </button>
        </div>
      </div>
    </main>
  );
}

export function OpeningScene({ view, store }: { view: ViewState; store: Store }) {
  const [step, setStep] = useState<ComposerStep>("choices");
  const [customText, setCustomText] = useState("");
  const [draft, setDraft] = useState("");
  const [draftKnown, setDraftKnown] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const composing = store.state.wowComposerOpen;
  const busy = store.state.busy;

  const closeComposer = (): void => {
    store.closeWowComposer();
    setStep("choices");
    setCustomText("");
    setDraft("");
  };

  useEffect(() => {
    const handler = (event: KeyboardEvent): void => {
      if (event.code === "Escape" && store.state.wowComposerOpen) closeComposer();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [store]);

  if (view.wow.decided && store.state.wowResult) {
    return (
      <>
        <Result view={view} store={store} />
        {store.state.toast && <Toast notice={store.state.toast} store={store} />}
      </>
    );
  }

  const askDirector = async (): Promise<void> => {
    setDrafting(true);
    try {
      const result = await store.perform("compose_director_message", {});
      const known = result.data.template_id !== undefined && hasKey(result.data.template_id);
      // The draft is sent as text, so the player's language is what Earth transmits.
      setDraft(known ? t(result.data.template_id ?? "", result.data.params) : result.data.draft);
      setDraftKnown(known);
      setStep("draft");
    } catch {
      // `perform` has already told the player why; the composer stays on its choices.
    } finally {
      setDrafting(false);
    }
  };

  const send = (text: string): void => {
    store.closeWowComposer();
    void store.wowReply(text);
  };

  const landsYear = yearOfGeneration(view, REPLY_LANDS_GENERATION);
  const backYear = yearOfGeneration(view, ANSWER_BACK_GENERATION);

  return (
    <main class="opening" data-step="decision">
      <div class="opening-column">
        <p class="eyebrow">{t("opening.date")}</p>
        <h1 class="opening-title">{t("opening.title")}</h1>
        <Printout />
        <p class="scene-text">
          <Rich k="opening.story" params={{ distance: formatNumber(SOURCE_DISTANCE_LY, { grouping: true }) }} />
        </p>
        <p class="asof">{t("opening.question")}</p>

        <div class="opening-options">
          <div class="opening-option">
            <button
              type="button"
              class="act is-recommended"
              data-testid="action-wow_reply"
              data-disabled={busy ? "true" : "false"}
              disabled={busy}
              onClick={() => store.openWowComposer()}
            >
              <span class="act-label">{t("opening.reply")}</span>
            </button>
            <p class="opening-cost">
              <Rich
                k="opening.reply_cost"
                params={{ lands: REPLY_LANDS_GENERATION, lands_year: landsYear, back: ANSWER_BACK_GENERATION, back_year: backYear }}
              />
            </p>
            <p class="opening-gain">
              <Rich k="opening.reply_gain" params={{ points: REPLY_RESEARCH_POINTS, support: REPLY_SUPPORT_POINTS }} />
            </p>
          </div>
          <div class="opening-option">
            <button
              type="button"
              class="act"
              data-testid="action-wow_silent"
              data-disabled={busy ? "true" : "false"}
              disabled={busy}
              onClick={() => void store.wowSilent()}
            >
              <span class="act-label">{t("opening.stay_silent")}</span>
            </button>
            <p class="opening-cost">{t("opening.silent_cost")}</p>
            <p class="opening-gain">{t("opening.silent_gain", { percent: SILENT_DAMAGE_REDUCTION })}</p>
          </div>
        </div>
        <p class="title-assumption">
          <Rich k="opening.note" />
        </p>
      </div>

      {composing && (
        <div class="scene-backdrop" onClick={closeComposer}>
          <div class="scene" role="dialog" aria-modal="true" data-testid="opening-composer" onClick={(event) => event.stopPropagation()}>
            <p class="eyebrow">{t("opening.reply")}</p>
            <h2 class="scene-title">{t("opening.compose")}</h2>
            <p class="scene-text">
              <Rich k="opening.compose_lead" params={{ distance: formatNumber(SOURCE_DISTANCE_LY, { grouping: true }) }} />
            </p>
            {step === "choices" && (
              <ul class="choice-list">
                <li>
                  <button type="button" class="choice" data-testid="opening-option" data-option="standard" onClick={() => setStep("standard")}>
                    <span class="choice-head">
                      <span class="choice-name">{t("opening.standard")}</span>
                    </span>
                    <span class="choice-note">{t("opening.standard_note")}</span>
                  </button>
                </li>
                <li>
                  <button type="button" class="choice" data-testid="opening-option" data-option="custom" onClick={() => setStep("custom")}>
                    <span class="choice-head">
                      <span class="choice-name">{t("opening.custom")}</span>
                    </span>
                    <span class="choice-note">{t("opening.custom_note", { limit: MESSAGE_LIMIT })}</span>
                  </button>
                </li>
                <li>
                  <button type="button" class="choice" data-testid="opening-option" data-option="draft" disabled={drafting} onClick={() => void askDirector()}>
                    <span class="choice-head">
                      <span class="choice-name">{t("opening.draft")}</span>
                    </span>
                    <span class="choice-note">{t("opening.draft_note")}</span>
                  </button>
                </li>
              </ul>
            )}
            {step === "standard" && (
              <blockquote class="scene-quote" data-testid="opening-text">
                {t(STANDARD_REPLY_KEY)}
              </blockquote>
            )}
            {step === "custom" && (
              <>
                <textarea
                  class="field field-area"
                  rows={5}
                  maxLength={MESSAGE_LIMIT}
                  aria-label={t("opening.custom")}
                  placeholder={t("opening.custom_placeholder")}
                  value={customText}
                  onInput={(event) => setCustomText((event.target as HTMLTextAreaElement).value)}
                />
                <p class="scene-facts">{t("opening.counter", { used: customText.length, limit: MESSAGE_LIMIT })}</p>
              </>
            )}
            {step === "draft" && (
              <blockquote class="scene-quote" data-testid="opening-text" {...(draftKnown ? {} : { "data-i18n-fallback": true })}>
                {draft}
              </blockquote>
            )}
            <div class="scene-actions">
              <button type="button" class="act" onClick={step === "choices" ? closeComposer : () => setStep("choices")}>
                <span class="act-label">{t(step === "choices" ? "dialog.cancel" : "handover.back")}</span>
              </button>
              {step !== "choices" && (
                <button
                  type="button"
                  class="act is-recommended"
                  data-testid="opening-send"
                  // An empty letter would go as the standard text, which the player has not been shown here.
                  disabled={step === "custom" && !customText.trim()}
                  onClick={() => send(step === "standard" ? "" : step === "custom" ? customText : draft)}
                >
                  <span class="act-label">{t("dialog.send")}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      {store.state.toast && <Toast notice={store.state.toast} store={store} />}
    </main>
  );
}
