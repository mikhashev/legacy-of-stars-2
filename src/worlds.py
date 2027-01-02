"""The three worlds a game may be played in: how many neighbours there are, and how long they live.

Nobody knows the real number. `crowded` is the world of the game since its beginning, far denser
than the published estimates give for civilizations this young. The other two follow from a lifetime: with the milder case of
Westby & Conselice 2020 (arXiv:2004.03968, at least 928 civilizations in the Galaxy for a lifetime
of a century, in proportion to it) the stars within the catalogue's 159 light-years would have
about three neighbours for a lifetime of a million years. So 5.6 million years give as many as the
crowded world has, and half a million years one or two.

In a world with a lifetime everybody has the same small chance to end in every century, which makes
the ages of the living those of a steady state: many are young compared with the mean, few are
far older.

The living are the births of a year times the mean lifetime (`spec/NeighbourSpec.lean`), so a world
also says how often somebody has to be born among the catalogue's stars: `birth_every`.
"""
from dataclasses import dataclass
from typing import Optional


@dataclass(frozen=True)
class World:
    #: Of the chance of the crowded world that somebody arose at a star.
    share: float
    #: Mean lifetime in years; None: ages and dangers of the crowded world.
    lifetime: Optional[int]
    #: Years between two births among the catalogue's stars. Where there is no lifetime it is the
    #: longest they can be: the living younger than 90 cannot outnumber the births of 90 years.
    birth_every: int
    #: Civilizations that have to answer for the contact victory.
    contacts_goal: int


CROWDED = "crowded"
WORLDS = {
    CROWDED: World(share=1.0, lifetime=None, birth_every=25, contacts_goal=5),
    "ancient": World(share=0.85, lifetime=5_600_000, birth_every=330_000, contacts_goal=5),
    "rare": World(share=0.076, lifetime=500_000, birth_every=330_000, contacts_goal=1),
}
#: The dead whose silence began in these last years are still found.
REMEMBERED_YEARS = 5000


class UnknownWorld(ValueError):
    """A world nobody knows: `args[0]` names it and the known ones."""


def world_named(name: object) -> World:
    world = WORLDS.get(name) if isinstance(name, str) else None
    if world is None:
        raise UnknownWorld(f"unknown world '{name}'; known: {', '.join(WORLDS)}")
    return world
