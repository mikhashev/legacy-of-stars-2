# Proved rules and how they reach the code

- [TimeSpec.lean](TimeSpec.lean) states the travel-time rules, proves that none of them beats
  light, and prints the answer table. It needs only Lean itself, no Mathlib.
- [time_table.csv](time_table.csv) is that table, generated. Each line holds until the next one.
- [SignalSpec.lean](SignalSpec.lean) does the same for who can hear Earth (the leakage front,
  how a signal fades with distance, when a change in it is noticed) and for the time light takes to the planets;
  [signal_table.csv](signal_table.csv) is its table.
- [NeighbourSpec.lean](NeighbourSpec.lean) does it for the neighbours: the living are the births of a year
  times the mean lifetime, and a talk takes two crossings;
  [neighbour_table.csv](neighbour_table.csv) is its table. The three worlds are held to it.
- [ScaleSpec.lean](ScaleSpec.lean) does it for the two scales of a civilization: Kardashev's, how much power
  it commands (by Sagan's rule), and Barrow's, how small it can build, with the two laws under the second:
  light that shows a smaller size comes in dearer quanta, and forgetting a bit gives off heat.
  [scale_table.csv](scale_table.csv) is its table; `src/scales.py` and `web/src/core/scales.ts` are held to
  it by `tests/test_time_spec.py` and `web/tests/unit/core/scales.test.ts`. No rule of the game uses them yet.
- [rules.json](rules.json) lists every rule with its engine function, its theorems and its test.
- [numbers.json](numbers.json) lists every number the TypeScript core writes: what it is, whether it is
  `measured`, follows from `physics`, comes from a published `model`, is `invented` by us or only
  `technical`, and its source. `web/tests/unit/core/numbers.test.ts` fails on a number without a row.

`tests/test_time_spec.py` calls the real engine functions at every hundredth of a light-year from
1 to 1,800 and compares them with the table, and the leakage rules with the second one. The
planets' light times are drawn by the front end, so `web/tests/unit/scene/home/scale.test.ts`
compares those. It also checks that everything `rules.json` names
exists, and, where Lean is installed, that the table is what the specification prints today.

The TypeScript core the game plays by (`web/src/core/`) is held to the same two tables by `web/tests/unit/core/time.test.ts`, and
its random generator to numbers Python prints (`tests/core_reference.py`).

After changing a rule: edit `TimeSpec.lean`, regenerate, run the tests.

    lean --run spec/TimeSpec.lean > spec/time_table.csv
    lean --run spec/SignalSpec.lean > spec/signal_table.csv
    lean --run spec/NeighbourSpec.lean > spec/neighbour_table.csv
    lean --run spec/ScaleSpec.lean > spec/scale_table.csv
    python -m unittest tests.test_time_spec

On GitHub every push to `main` runs the proofs, the table and the engine's tests before the site is
published; if one fails, the site stays as it was. [lean-toolchain](lean-toolchain) names the Lean
version used there.

The proofs are about the rules as written in Lean. That the engine follows them is shown by the
comparison, not by a proof, and only for the functions `rules.json` names.

Eight columns are in generations (`round_trip`, `one_way`, `fleet`, `ark`, `sail`, `fusion`,
`slow_fleet`, `probe_report`) and two in whole years
(`launch_seen`, `all_clear`): the dates the screen shows for a launch and for a message's
all-clear are these, added to a year the engine already holds.
