"""
Text as a key plus parameters (DEMO_PLAN 5.7).

A player-facing text is a catalogue key and its parameters, and the same key renders in every
language.  The engine keeps composing its English exactly as it always has; this module lets
it say, beside that English, which key and parameters it was made from:

    summary = textkeys.text("log.sent_message", f"Sent message to {name}", system=name)

`summary` *is* the English string - it compares, hashes, concatenates and serializes as the
`str` it was built from, byte for byte - and it also carries `summary.key` and
`summary.params`.  At the point where the text leaves the engine:

    entry = {"action": "send_message", **textkeys.fields("summary", summary)}
    # {"action": ..., "summary": "Sent message to ...", "summary_key": "log.sent_message",
    #  "summary_params": {"system": "..."}}

What a parameter *means* is not said here.  The engine passes raw values - a star's name, a
year, a technology id, a number - and the catalogue string says how to show each one
(`{system, star}`, `{year, year}`, `{tech, key, tech.name.}`), so no engine code changes when
a language needs a different form.  The format is described in `web/src/i18n/index.ts`.

Three things to know when using it:

- Any `str` operation on a `Text` (`+`, an f-string, `.strip()`, a slice) returns a plain
  `str` and the reference is gone.  A text built from several texts is made with `join`,
  which keeps every part's reference.
- A reference may say only what the English beside it says, and exists only when that
  English does: `fields` writes no key for a plain string, and none for an empty one.
- A `Text` saved to JSON comes back as a plain string.  A text that is stored in a save and
  shown again later is saved with `ref()` beside it and rebuilt with `restore()`.

Nothing in here is a rule, reads the clock or draws a random number.
"""
from contextlib import contextmanager
from typing import Any, Dict, Iterable, Iterator, List, Optional, Set

#: The key of a text that is other texts joined by a separator.  Both sides know it without
#: a catalogue entry: the front-end renders each part and joins them with `sep`.
JOIN_KEY = "text.join"

#: What a parameter may be once it is in a reference: JSON scalars, a nested reference
#: (`{"key": ..., "params": ...}`) or a list of those.
Param = Any

_recorders: List[Set[str]] = []


class Text(str):
    """English text that remembers the key and parameters it was made from."""

    key: Optional[str]
    params: Dict[str, Param]

    def __new__(cls, english: str = "", key: Optional[str] = None,
                params: Optional[Dict[str, Param]] = None) -> "Text":
        self = super().__new__(cls, english)
        self.key = key
        self.params = dict(params) if params else {}
        return self

    def __getnewargs__(self):
        # So copy and pickle rebuild the reference along with the string.
        return (str(self), self.key, self.params)


def _plain(value: Any) -> Param:
    """A parameter value as it travels in JSON; a `Text` becomes its nested reference."""
    if isinstance(value, Text) and value.key is not None:
        return {"key": value.key, "params": dict(value.params)}
    if value is None or isinstance(value, (str, bool, int, float)):
        return str(value) if isinstance(value, str) else value
    if isinstance(value, (list, tuple)):
        return [_plain(item) for item in value]
    if isinstance(value, dict) and isinstance(value.get("key"), str):
        return {"key": value["key"], "params": {k: _plain(v) for k, v in (value.get("params") or {}).items()}}
    raise TypeError(f"a text parameter must be a JSON scalar, a Text or a list of them, not {type(value).__name__}")


def text(key: str, english: str, **params: Any) -> Text:
    """`english`, unchanged, carrying `key` and `params`.

    The key is written as a literal at the call site (`tools/i18n/check.py` finds it there);
    a key built at run time is an f-string, which the check reads as a pattern.
    """
    if not isinstance(key, str) or not key:
        raise ValueError("a text key must be a non-empty string")
    if not isinstance(english, str):
        raise TypeError(f"the English of {key!r} must be a str, not {type(english).__name__}")
    for recorder in _recorders:
        recorder.add(key)
    return Text(english, key, {name: _plain(value) for name, value in params.items()})


def join(parts: Iterable[str], sep: str = "\n") -> Text:
    """`sep.join(parts)`, unchanged, carrying each part's reference.

    A part that is a plain string travels as written (a player's own words, a name).  A plain
    string holding an English sentence has no reference, and check L3 will say so.
    """
    parts = list(parts)
    return Text(sep.join(parts), JOIN_KEY, {"parts": [_plain(part) for part in parts], "sep": sep})


def ref(value: Any) -> Optional[Dict[str, Any]]:
    """`{"key": ..., "params": ...}` for a `Text`, `None` for anything else."""
    if isinstance(value, Text) and value.key is not None:
        return {"key": value.key, "params": dict(value.params)}
    return None


def fields(name: str, value: Any) -> Dict[str, Any]:
    """The contract's field group for one text: `name`, and `name_key`, `name_params` beside it.

    For a plain string, or an empty one, only `name` is written.
    """
    english = "" if value is None else str(value)
    out: Dict[str, Any] = {name: english}
    reference = ref(value)
    if reference is not None and english:
        out[f"{name}_key"] = reference["key"]
        out[f"{name}_params"] = reference["params"]
    return out


def template_fields(value: Any) -> Dict[str, Any]:
    """`{"template_id": ..., "params": ...}` for a bank text, `{}` for a plain string.

    A bank text is a `Text` whose key is its `template_id` (a `template_id` is a catalogue
    key, so the front-end renders it like any other).  Merge the result into the same `data`
    that carries the English.
    """
    reference = ref(value)
    if reference is None or not str(value):
        return {}
    return {"template_id": reference["key"], "params": reference["params"]}


def restore(english: str, reference: Optional[Dict[str, Any]]) -> str:
    """The `Text` a saved pair (`english`, `ref(text)`) stood for; `english` itself without one."""
    if not reference or not isinstance(reference.get("key"), str):
        return english
    return Text(english, reference["key"], reference.get("params") or {})


@contextmanager
def recording() -> Iterator[Set[str]]:
    """Collects every key passed to `text()` inside the block (for the language checks)."""
    seen: Set[str] = set()
    _recorders.append(seen)
    try:
        yield seen
    finally:
        _recorders.remove(seen)
