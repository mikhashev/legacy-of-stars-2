# Saves of published versions

One save file of every engine that was ever on the site (and of v1.0, the console release), each
written by that engine itself: `<date>-<commit>.json`, the commit being the one that was deployed.
Deploys that did not change `src/` have no file of their own.

A player's save outlives the version that wrote it, so every one of these must load and be
playable: `tests/test_save_load.py` loads them, and `scripts/record_parity.py` plays each on for
both engines.

After a release that changed `src/`, add its save; nothing here is ever rewritten:

    git archive <commit> src data scripts | tar x -C <empty folder>
    python scripts/release_save.py <that folder> tests/data/saves/<date>-<commit>.json
