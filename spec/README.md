# Proved rules and how they reach the code

- [TimeSpec.lean](TimeSpec.lean) states the travel-time rules, proves that none of them beats
  light, and prints the answer table. It needs only Lean itself, no Mathlib.
- [time_table.csv](time_table.csv) is that table, generated. Each line holds until the next one.
- [rules.json](rules.json) lists every rule with its engine function, its theorems and its test.

`tests/test_time_spec.py` calls the real engine functions at every hundredth of a light-year from
1 to 1,800 and compares them with the table. It also checks that everything `rules.json` names
exists, and, where Lean is installed, that the table is what the specification prints today.

After changing a rule: edit `TimeSpec.lean`, regenerate, run the tests.

    lean --run spec/TimeSpec.lean > spec/time_table.csv
    python -m unittest tests.test_time_spec

On GitHub every push to `main` runs the proofs, the table and the engine's tests before the site is
published; if one fails, the site stays as it was. [lean-toolchain](lean-toolchain) names the Lean
version used there.

The proofs are about the rules as written in Lean. That the engine follows them is shown by the
comparison, not by a proof, and only for the six functions in the table.

Four columns are in generations (`round_trip`, `one_way`, `fleet`, `ark`) and two in whole years
(`launch_seen`, `all_clear`): the dates the screen shows for a launch and for a message's
all-clear are these, added to a year the engine already holds.
