"""Two scales for a civilization: how much power it commands, and how small it can build.

Kardashev's scale counts power; Sagan put a number on it. Barrow's scale (Impossibility, 1998,
p. 133) runs the other way, from things of our own size down to space and time themselves. He
names what is handled and gives no lengths: the sizes here are round figures of ours, close to
those of Gurses 2026 (arXiv:2609.35237).

Under the second scale lie two laws. Light of a shorter wave comes in dearer pieces, E = h c / size,
so looking deeper costs more for every quantum. And forgetting one bit at the temperature T gives
off at least k T ln 2 of heat (Landauer), so whoever computes has to shed heat.

The rules and their proofs are in `spec/ScaleSpec.lean`; these functions are held to the table it
prints, as `web/src/core/scales.ts` is. No rule of the game uses them: the interface only shows
where a civilization stands (`web/src/ui/scalesModel.ts`).

Whole numbers only. Sizes are in units of 10^-36 m, in which the Planck length is about 16;
energies in 10^-30 J, powers in 10^-30 W or in watts as said, temperatures in thousandths of a kelvin.
"""

#: Planck's constant in 10^-42 J s, the speed of light in m/s, Boltzmann's constant in 10^-29 J/K:
#: exact, the SI is defined by them.
PLANCK = 662607015
LIGHT = 299792458
BOLTZMANN = 1380649
#: Millionths: just below the natural logarithm of two, so that no heat is overstated.
LN2 = 693147
#: A metre in the unit of sizes.
METRE = 10 ** 36

#: Barrow's rungs, from our own size down: the name, and about how small the things handled are.
BARROW_RUNGS = (
    ("I-minus", METRE),                 # things of our own size
    ("II-minus", METRE // 10 ** 8),     # genes
    ("III-minus", METRE // 10 ** 9),    # molecules and their bonds
    ("IV-minus", METRE // 10 ** 10),    # single atoms
    ("V-minus", METRE // 10 ** 15),     # the nucleus
    ("VI-minus", METRE // 10 ** 18),    # quarks and leptons
    ("Omega-minus", 16),                # space and time: the Planck length
)


def _whole(value: int, least: int = 0) -> int:
    """A whole number not below `least`: the only kind these rules are proved for."""
    if isinstance(value, bool) or not isinstance(value, int) or value < least:
        raise ValueError(f"not a whole number from {least} up: {value!r}")
    return value


def quantum_energy(size: int) -> int:
    """Energy of one quantum of light as long as `size`, rounded down."""
    return PLANCK * LIGHT * 10 ** 24 // _whole(size, 1)


def barrow_rung(size: int) -> int:
    """How many of Barrow's rungs one has come down who works at `size`: 0 above a metre, 7 at the last."""
    _whole(size, 1)
    return len([name for name, reached_at in BARROW_RUNGS if size <= reached_at])


def type_power(tenths: int) -> int:
    """Watts of Kardashev's type `tenths / 10` by Sagan's rule: 10^16 W at Type I, ten times more for every tenth."""
    return 10 ** (_whole(tenths) + 6)


def kardashev_type(watts: int) -> int:
    """Kardashev's type of so many watts, in hundredths, rounded down; none below zero.

    Sagan's K = (log10 P - 6) / 10 without a logarithm: ten times K, and sixty more, is one less
    than the number of digits of P to the tenth power.
    """
    rest, digits = _whole(watts) ** 10, 1
    while rest >= 10:
        rest //= 10
        digits += 1
    return max(0, digits - 61)


def landauer_heat(bits: int, milli_kelvin: int) -> int:
    """Least heat of forgetting `bits` bits at this temperature, rounded down."""
    return _whole(bits) * _whole(milli_kelvin) * BOLTZMANN * LN2 // 10 ** 8
