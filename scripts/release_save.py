"""
A save file as a published version wrote it, for `tests/data/saves/` (see the README there).

    git archive <commit> src data scripts | tar x -C <empty folder>
    python scripts/release_save.py <that folder> tests/data/saves/<date>-<commit>.json

The engine and the player are those of the folder, not of this tree: nothing of today's code
touches the file. From the first version with the demo on, the game is the demo, played for eight
generations; before it, an ordinary game of twenty.
"""
import os
import random
import runpy
import sys
from pathlib import Path


def main(tree: str, out: str) -> int:
    os.environ["LOS_OFFLINE"] = "1"
    sys.path.insert(0, str(Path(tree).resolve()))
    player = runpy.run_path(str(Path(tree, "scripts", "auto_playtest.py")))["AutoPlayer"]
    from src import save_manager
    if Path(save_manager.__file__).resolve().parents[1] != Path(tree).resolve():
        raise SystemExit("this is not the engine of the folder")
    random.seed(1977)
    game = player(1, "balanced", seed=1977, max_gen=20)
    if Path(tree, "src", "demo_scenario.py").exists():
        from src.web_api import GameSession
        session = GameSession(offline=True)
        session.new_game(None, "first_300_years")
        game = player(1, "balanced", max_gen=8, program=session.program)
    game.run()
    Path(out).write_text(save_manager.serialize(game.program), encoding="utf-8", newline="\n")
    sys.stdout.write(f"{out}: generation {game.program.generation}\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(*sys.argv[1:]))
