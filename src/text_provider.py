"""
The seam through which written words enter the game (DEMO_PLAN 5.6).

The engine decides whether a text comes and what it means; a provider only writes it.  The
engine's decision travels in a `TextRequest`, the provider returns the words, and beside the
words their reference: a `textkeys.Text` whose key is the text's `template_id` (5.7), so the
same text renders in every language.

Today the written bank (`src/content.py`) is the only provider.  A later one, backed by a
model, plugs in at the same place - `ContentBank(provider=...)` - and falls back on the bank.
Its output has to be checked before it is shown (length, language, no hidden field named) and
stored in the save, so that a reload shows the same words; a text it returns without a
reference is shown as written, in the language it was written in.

The request is hidden-side data.  Its `intent` is what the player has to work out from the
words (whether a reply is honest, why a civilization died), so a request is never stored in
`view_state`, an event or a `PerformResult`, and a reference repeats nothing of it except the
values the text itself shows.
"""
from dataclasses import dataclass, field
from typing import Any, Mapping, Optional, Protocol

#: A reply from a living civilization.  `intent` is its strategy, `voice` its type.
REPLY = "reply"
#: The last transmission of a dead one.  `intent` is its category, `voice` its type.
SWAN_SONG = "swan_song"
#: The Wow! source's answer to the reply of 1977.
WOW_REPLY = "wow_reply"
#: Earth's reply of 1977 as the current director would word it.
DIRECTOR_DRAFT = "director_draft"
#: A one-off written message.  `intent` is its name.
SPECIAL = "special"


@dataclass(frozen=True)
class TextRequest:
    """What the engine decided, and what the writer could know in the year it wrote."""

    kind: str
    #: The decision the words must carry.  Never shown to the player as such.
    intent: Optional[str] = None
    #: Who is writing, where that changes the voice.
    voice: Optional[str] = None
    #: Facts the writer may use: names, years, the letter it is answering.
    context: Mapping[str, Any] = field(default_factory=dict)


class TextProvider(Protocol):
    """Anything that can write the text a request asks for."""

    def compose(self, request: TextRequest) -> str:
        """The words.  A `textkeys.Text` when they have a `template_id`, a plain `str` when not."""
        ...
