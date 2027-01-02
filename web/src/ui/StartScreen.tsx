/**
 * The title: the game's name, the demo slice as the one obvious way in, a full game for
 * anyone who wants another sky, the saves of this browser, and the assumption this universe
 * is built on, said as an assumption (DEMO_PLAN 5.9). How many neighbours a full game has is the
 * player's choice; the demo is always played in the crowded world.
 * i18n-keys: world.*, assumption.world.*
 */
import { useEffect, useState } from "preact/hooks";
import { DEMO_SCENARIO } from "../debug";
import { WORLD_NAMES } from "../core/worlds";
import { LANGUAGES, type Lang, getLang, setLang, t } from "../i18n/index";
import { listSaves, type SaveMeta } from "../saves";
import { resolveSeed, seedPreview } from "../seed";
import type { Store } from "../store";
import type { WorldName } from "../types";
import { ImportButton, LANGUAGE_NAMES, SaveList, Sheets, assumptionOf } from "./Sheets";
import { Rich } from "./text";
import { Toast } from "./Toast";

/** The six characters of the 1977 printout, set down the page as they were printed. */
export const PRINTOUT = ["6", "E", "Q", "U", "J", "5"] as const;

export function StartScreen({ store }: { store: Store }) {
  // The sky's three.js chunk is fetched lazily by the main screen. The player is idle here
  // for as long as it takes to choose, so warm it now; a failure is nothing, the main
  // screen awaits its own import().
  useEffect(() => {
    void import("../scene/StarMap").catch(() => {});
  }, []);

  // Escape closes the one sheet the title can open.
  useEffect(() => {
    const handler = (event: KeyboardEvent): void => {
      if (event.code === "Escape" && store.state.sheet) store.closeSheet();
      if (event.code === "F1") {
        event.preventDefault();
        store.toggleSheet("help");
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [store]);

  const [seed, setSeed] = useState("");
  const [world, setWorld] = useState<WorldName>("crowded");
  const [saves, setSaves] = useState<SaveMeta[]>(() => listSaves());
  const busy = store.state.busy;
  const preview = seedPreview(seed);
  const lang = getLang();
  const current: Lang = lang === "xx" ? "en" : lang;
  const next = LANGUAGES[(LANGUAGES.indexOf(current) + 1) % LANGUAGES.length] ?? current;

  const startFull = (): void => {
    const trimmed = seed.trim();
    void store.newGame(trimmed === "" ? undefined : resolveSeed(trimmed), undefined, world);
  };

  return (
    <main class="title-screen" data-sheet={store.state.sheet ?? ""}>
      <div class="title-printout" aria-hidden="true" data-verbatim>
        {PRINTOUT.map((character) => (
          <span key={character}>{character}</span>
        ))}
      </div>
      <div class="title-block">
        <p class="eyebrow">{t("title.demo")}</p>
        <h1 class="title-name">{t("title.name")}</h1>
        <p class="title-text">{t("pitch.text")}</p>

        <button type="button" class="act is-recommended title-begin" data-testid="start-demo" disabled={busy} onClick={() => void store.newGame(undefined, DEMO_SCENARIO)}>
          <span class="act-label">{t("title.begin")}</span>
          <span class="act-cost">{t("title.begin_note")}</span>
        </button>

        <section class="title-part">
          <h2 class="section-label">{t("title.full_game")}</h2>
          <fieldset class="world-choice" data-testid="world">
            <legend class="title-note">{t("title.world")}</legend>
            <div class="world-options">
              {WORLD_NAMES.map((name) => (
                <label key={name} class="world-option">
                  <input type="radio" name="world" value={name} checked={name === world} data-testid={`world-${name}`} onChange={() => setWorld(name)} />
                  <span>{t(`world.${name}`)}</span>
                </label>
              ))}
            </div>
            <p class="title-note" data-testid="world-note" aria-live="polite">
              {t(`world.${world}.note`)}
            </p>
          </fieldset>
          <div class="field-row">
            <input
              type="text"
              class="field"
              data-testid="start-seed"
              aria-label={t("title.seed")}
              placeholder={t("title.seed_placeholder")}
              value={seed}
              onInput={(event) => setSeed((event.target as HTMLInputElement).value)}
            />
            <button type="button" class="plain-button" data-testid="start-new" disabled={busy} onClick={startFull}>
              {t("title.start")}
            </button>
          </div>
          <p class="title-note">{preview ? t(preview.key, preview.params) : t("title.seed_note")}</p>
        </section>

        <section class="title-part">
          <h2 class="section-label">{t("title.continue")}</h2>
          <SaveList store={store} saves={saves} onMissing={() => setSaves(listSaves())} />
          <ImportButton store={store} testid="start-import" />
        </section>

        <nav class="title-nav" aria-label={t("nav.label")}>
          <button type="button" class="quiet-link" data-testid="sheet-open-help" onClick={() => store.toggleSheet("help")}>
            {t("nav.help")}
          </button>
          <button type="button" class="quiet-link" data-testid="sheet-open-settings" onClick={() => store.toggleSheet("settings")}>
            {t("nav.settings")}
          </button>
          <button type="button" class="quiet-link" data-testid="sheet-open-glossary" onClick={() => store.toggleSheet("glossary")}>
            {t("nav.glossary")}
          </button>
          <button type="button" class="quiet-link" data-testid="start-language" data-value={current} lang={next} onClick={() => setLang(next)}>
            <span data-verbatim>{LANGUAGE_NAMES[next]}</span>
          </button>
        </nav>
        <p class="title-assumption" data-testid="assumption">
          <Rich k={assumptionOf(world)} />
        </p>
      </div>

      <Sheets view={null} store={store} world={world} />
      {store.state.toast && <Toast notice={store.state.toast} store={store} />}
    </main>
  );
}
