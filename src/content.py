"""
Offline narrative content for Legacy of Stars.

Alien replies, swan songs, WOW! signal texts and other written messages live in
data/templates/ and are filled with game context here.  The LLM, when
available, may replace them; the bank guarantees the game always has words.

How the bank is laid out (DEMO_PLAN 5.7):
  data/templates/<bank>.json         which texts answer which decision of the engine: lists of
                                     `template_id`s grouped the way the engine picks them
  data/templates/<bank>.<lang>.json  the texts themselves, a flat map from `template_id` to
                                     text in the catalogue's format, one file per language
A `template_id` is opaque.  The grouping (a reply's strategy, a swan song's category, the type
of the civilization) is exactly what the player must not be told, so an id names none of it.

Every function returns the English it always returned, byte for byte, as a `textkeys.Text`
that also carries the `template_id` and the parameters the text shows.  Python renders English
only; the front-end renders the same id in the player's language.
"""
import json
import logging
import random
import re
from pathlib import Path
from typing import Any, Dict, List, Optional

from . import textkeys
from .text_provider import DIRECTOR_DRAFT, REPLY, SPECIAL, SWAN_SONG, WOW_REPLY, TextProvider, TextRequest

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
TEMPLATES_DIR = DATA_DIR / "templates"

#: What the bank says when a file or a group is missing.  Each is also in
#: data/templates/fallbacks.<lang>.json under the id beside it.
GENERIC_REPLY = ("A transmission from {system} has arrived. Its structure is unmistakably artificial, "
                 "its content only partly decoded. Someone out there is answering.")
GENERIC_REPLY_ID = "bank.b943cb"
GENERIC_SWAN_SONG = ("[SIGNAL FRAGMENT] ... this is {system} ... we existed for {existence_duration} ... "
                     "remember us ... [SIGNAL LOST]")
GENERIC_SWAN_SONG_ID = "bank.b83ecc"
GENERIC_WOW_REPLY = "We heard you. Thirty-six centuries later, we are still glad you spoke."
GENERIC_WOW_REPLY_ID = "bank.6348c4"
GENERIC_DIRECTOR_DRAFT = "Greetings from Earth. We heard your signal and we answer with hope."
GENERIC_DIRECTOR_DRAFT_ID = "bank.71bbff"

#: `{name}`, `{name, format}` or `{name, format, style}`: the placeholders a bank text may use.
#: The format says how the front-end shows the value (`star`, `number`, `list`); the English
#: built here shows the engine's value as it is.
_PLACEHOLDER = re.compile(r"\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*(?:,\s*([a-z]+)\s*(?:,[^{}]*)?)?\}")
#: `[[term_id|shown text]]`, a glossary term (DEMO_PLAN 5.8).  English shows the text alone.
_TERM = re.compile(r"\[\[[a-z0-9_]+\|([^\[\]]*)\]\]")


def _duration_reference(value: Any, context: Dict[str, Any]) -> Any:
    """How long a civilization lasted, as the number of years its English phrase states.

    The engine sends the phrase (`existence_duration`, "12 thousand years") and the number it
    stands for (`existence_years`, 12000).  Without the number the phrase travels as written.
    """
    years = context.get("existence_years")
    if isinstance(years, int) and not isinstance(years, bool):
        return {"key": "bank.duration.years", "params": {"n": years}}
    return value


def _traits_reference(value: Any, context: Dict[str, Any]) -> Any:
    """`"bold, patient"` as a list of trait names a language can word its own way.

    i18n-keys: bank.trait.*
    """
    if not isinstance(value, str) or not value:
        return value
    return [{"key": f"bank.trait.{name.strip().replace(' ', '_')}", "params": {}} for name in value.split(",")]


_person_keys: Optional[frozenset] = None


def _known_person_keys() -> frozenset:
    """The `person.*` keys of the catalogue (data/i18n/en.json), read once."""
    global _person_keys
    if _person_keys is None:
        try:
            with open(DATA_DIR / "i18n" / "en.json", "r", encoding="utf-8") as f:
                _person_keys = frozenset(key for key in json.load(f) if key.startswith("person."))
        except (OSError, json.JSONDecodeError) as exc:
            logging.warning(f"Catalogue unavailable, names stay as written: {exc}")
            _person_keys = frozenset()
    return _person_keys


def _person_reference(value: Any, context: Dict[str, Any]) -> Any:
    """`"Dr. Charlotte Brown"` as its tokens, so a language can write the name its own way.

    A token the catalogue has no `person.*` key for travels as written; a name with no known
    token at all stays the plain string it was.
    """
    if not isinstance(value, str) or not value.strip():
        return value
    known = _known_person_keys()
    parts: List[Any] = []
    for token in value.split():
        key = "person." + "".join(ch for ch in token.lower() if ch.isalnum())
        parts.append({"key": key, "params": {}} if key in known else token)
    if all(isinstance(part, str) for part in parts):
        return value
    return {"key": textkeys.JOIN_KEY, "params": {"parts": parts, "sep": " "}}


#: Three values reach the bank as finished English phrases; a reference needs their parts.
_STRUCTURED = {"existence_duration": _duration_reference, "traits": _traits_reference,
               "director": _person_reference}
#: A placeholder that is not called what the engine calls the value.  `traits` in a reference
#: would read as the contract's `director.traits`, which has `trait_ids` beside it; this one is
#: a list of words inside a letter.
_CONTEXT_NAMES = {"program_traits": "traits"}


class ContentBank:
    """Loads template banks lazily and fills them with context.

    The bank is the `TextProvider` the game ships with (`src/text_provider.py`).  Its public
    functions describe what the engine decided as a `TextRequest` and hand it to
    `self.provider`, which is the bank itself unless another provider was given.
    """

    def __init__(self, templates_dir: Path = TEMPLATES_DIR, provider: Optional[TextProvider] = None):
        self.templates_dir = Path(templates_dir)
        self.provider: TextProvider = provider if provider is not None else self
        self._cache: Dict[str, dict] = {}

    # ------------------------------------------------------------------ plumbing
    def _load(self, name: str) -> dict:
        if name not in self._cache:
            path = self.templates_dir / f"{name}.json"
            try:
                with open(path, "r", encoding="utf-8") as f:
                    self._cache[name] = json.load(f)
            except (OSError, json.JSONDecodeError) as exc:
                logging.warning(f"Template bank '{name}' unavailable: {exc}")
                self._cache[name] = {}
        return self._cache[name]

    @staticmethod
    def fill(template: str, ctx: Optional[dict]) -> str:
        """The English of a template: every placeholder replaced by its value as the engine gave it.

        An unknown placeholder stays visible as `{name}` instead of raising.
        """
        values = ctx or {}

        def shown(match: "re.Match[str]") -> str:
            name = _CONTEXT_NAMES.get(match.group(1), match.group(1))
            return str(values[name]) if name in values else "{" + name + "}"

        return _PLACEHOLDER.sub(shown, _TERM.sub(r"\1", template))

    @staticmethod
    def _params(template: str, ctx: Optional[dict]) -> Dict[str, Any]:
        """The values a text shows, and only those: a reference says no more than its English."""
        values = ctx or {}
        params: Dict[str, Any] = {}
        for match in _PLACEHOLDER.finditer(template):
            name, style = match.group(1), match.group(2)
            source = _CONTEXT_NAMES.get(name, name)
            if source not in values:
                continue
            value = values[source]
            if source in _STRUCTURED:
                value = _STRUCTURED[source](value, values)
            elif style == "number" and isinstance(value, str):
                try:
                    value = float(value)
                except ValueError:
                    pass                      # not a number after all: shown as written
            params[name] = value
        return params

    def _written(self, template_id: Optional[str], template: str, ctx: Optional[dict]) -> str:
        english = self.fill(template, ctx)
        if template_id is None:
            return english
        return textkeys.text(template_id, english, **self._params(template, ctx))

    def _pick(self, bank: str, variants: Optional[List[str]], ctx: Optional[dict],
              fallback_id: Optional[str], fallback: str) -> str:
        if variants:
            entry = random.choice(variants)
            template = self._load(f"{bank}.en").get(entry)
            if template is not None:
                return self._written(entry, template, ctx)
            # Not an id of the English table: the entry is the text itself, a text that has no
            # other language yet and so no reference.
            return self._written(None, entry, ctx)
        return self._written(fallback_id, fallback, ctx)

    # ------------------------------------------------------------------ the provider
    def compose(self, request: TextRequest) -> str:
        """The bank's text for a request (`TextProvider`)."""
        ctx = dict(request.context)
        if request.kind == REPLY:
            return self._reply(request.intent or "", request.voice, ctx)
        if request.kind == SWAN_SONG:
            return self._swan_song(request.intent or "", request.voice, ctx)
        if request.kind == WOW_REPLY:
            return self._pick("wow_responses", self._load("wow_responses").get("friendly"), ctx,
                              GENERIC_WOW_REPLY_ID, GENERIC_WOW_REPLY)
        if request.kind == DIRECTOR_DRAFT:
            return self._pick("wow_responses", self._load("wow_responses").get("director_message"), ctx,
                              GENERIC_DIRECTOR_DRAFT_ID, GENERIC_DIRECTOR_DRAFT)
        if request.kind == SPECIAL:
            key = request.intent or ""
            # A message nobody wrote has no text to refer to: its name is all there is to show.
            return self._pick("special_messages", self._load("special_messages").get(key), ctx,
                              None, "{system}: " + key.replace("_", " "))
        raise ValueError(f"the bank has no text of kind {request.kind!r}")

    def _reply(self, strategy: str, civ_type: Optional[str], ctx: dict) -> str:
        data = self._load("alien_replies")
        block = data.get(strategy) or data.get("LR") or {}
        variants = block.get(civ_type or "any") or block.get("any")
        return self._pick("alien_replies", variants, ctx, GENERIC_REPLY_ID, GENERIC_REPLY)

    def _swan_song(self, category: str, civ_type: Optional[str], ctx: dict) -> str:
        data = self._load("swan_songs")
        text = self._pick("swan_songs", data.get(category), ctx, GENERIC_SWAN_SONG_ID, GENERIC_SWAN_SONG)
        if civ_type == "failed_transition":
            suffixes = data.get("failed_transition_suffix")
            if suffixes:
                suffix = self._pick("swan_songs", suffixes, ctx, None, "")
                if textkeys.ref(text) is not None and textkeys.ref(suffix) is not None:
                    return textkeys.join([text, suffix], sep="\n\n")
                # One part has no reference, so the whole has none: a reference that covered
                # half of a text would show the other half in English without saying so.
                return str(text) + "\n\n" + str(suffix)
        return text

    # ------------------------------------------------------------------ banks
    def alien_reply(self, strategy: str, civ_type: Optional[str], ctx: Optional[dict] = None) -> str:
        """Reply from a living civilization. strategy: LB / LR / LBA; civ_type may be None."""
        return self.provider.compose(TextRequest(REPLY, intent=strategy, voice=civ_type, context=ctx or {}))

    def swan_song(self, category: str, civ_type: Optional[str], ctx: Optional[dict] = None) -> str:
        """Final transmission of an extinct civilization."""
        return self.provider.compose(TextRequest(SWAN_SONG, intent=category, voice=civ_type, context=ctx or {}))

    def wow_friendly(self, ctx: Optional[dict] = None) -> str:
        return self.provider.compose(TextRequest(WOW_REPLY, context=ctx or {}))

    def director_message(self, ctx: Optional[dict] = None) -> str:
        return self.provider.compose(TextRequest(DIRECTOR_DRAFT, context=ctx or {}))

    def special(self, key: str, ctx: Optional[dict] = None) -> str:
        """Named one-off messages: mirror_friendly, mirror_hostile, genesis_greeting, genesis_hostile."""
        return self.provider.compose(TextRequest(SPECIAL, intent=key, context=ctx or {}))

    def mirror_reply(self, hostile: bool, ctx: Optional[dict] = None) -> str:
        return self.special("mirror_hostile" if hostile else "mirror_friendly", ctx)

    def genesis_greeting(self, ctx: Optional[dict] = None) -> str:
        return self.special("genesis_greeting", ctx)
