"""Which lines and branches of the engine the recorded games never took (BACKLOG 2, step 1).

A comparison says nothing about code no recorded game went through, so the recorder watches the
engine while it plays and every gap has to be named in `parity_gaps.txt` with the reason it is
one. A gap without a reason fails the recording, and so does a reason for a gap that is closed.

Only what a recording keeps is watched: the actions, the view and the save. Code that merely
arranged a situation is not compared, so it does not count as played.
"""
import dis
import sys
from functools import lru_cache
from pathlib import Path
from types import CodeType
from typing import Any, Dict, Iterator, List, Optional, Set, Tuple

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"
GAPS = Path(__file__).with_name("parity_gaps.txt")
#: The console game: the new core has no console.
NOT_MOVED = ("__init__.py", "console.py", "game_interface.py")

# The ways are told apart by the bytecode, which is another one in every version: 3.14 alone would
# report hundreds of gaps that are none.
if sys.version_info[:2] != (3, 12):
    raise SystemExit(f"the recording needs Python 3.12, this is {sys.version.split()[0]}: set PYTHON to another interpreter")

TOOL = sys.monitoring.COVERAGE_ID
LINE, BRANCH = sys.monitoring.events.LINE, sys.monitoring.events.BRANCH

#: (file, first line of the function, its name) and then a line, or the offset of a jump and where it went.
Seen = Tuple[str, int, str, str, int, int]


def _moved(path: str) -> Optional[str]:
    file = Path(path)
    return file.name if file.parent == SRC and file.name not in NOT_MOVED else None


@lru_cache(maxsize=None)
def _file(code: CodeType) -> Optional[str]:
    return _moved(code.co_filename)


class Paths:
    """Watches the engine: between `start` and `stop`, and there only inside `with paths:`.

    Switching the events on and off makes Python prepare all its code again, so that is done once
    a game; what happens outside `with` is let through and not noted.
    """

    def __init__(self) -> None:
        self._seen: Set[Seen] = set()
        self._ways: Dict[Tuple[CodeType, int], int] = {}
        self._depth = 0
        sys.monitoring.use_tool_id(TOOL, "parity")
        sys.monitoring.register_callback(TOOL, LINE, self._line)
        sys.monitoring.register_callback(TOOL, BRANCH, self._branch)

    def _line(self, code: CodeType, line: int) -> Any:
        file = _file(code)
        if file:
            if not self._depth:
                return None
            self._seen.add((file, code.co_firstlineno, code.co_qualname, "line", line, 0))
        return sys.monitoring.DISABLE

    def _branch(self, code: CodeType, offset: int, destination: int) -> Any:
        if not self._depth:
            return None
        known = self._ways.get((code, offset))
        if known == destination:
            return None                                       # the other way may still come, however late
        file = _file(code)
        if not file:
            return sys.monitoring.DISABLE
        self._seen.add((file, code.co_firstlineno, code.co_qualname, "branch", offset, destination))
        if known is not None:
            return sys.monitoring.DISABLE                     # both ways are known
        self._ways[code, offset] = destination
        return None

    def __enter__(self) -> "Paths":
        self._depth += 1
        return self

    def __exit__(self, *_: Any) -> None:
        self._depth -= 1

    def start(self) -> None:
        self._ways.clear()                                    # so that a game counts the same after any other
        sys.monitoring.restart_events()
        sys.monitoring.set_events(TOOL, LINE | BRANCH)

    def stop(self) -> List[Seen]:
        """Every way not yet reported by this process."""
        sys.monitoring.set_events(TOOL, 0)
        taken, self._seen = sorted(self._seen), set()
        return taken


def _functions(code: CodeType) -> Iterator[CodeType]:
    for item in code.co_consts:
        if isinstance(item, CodeType):
            if item.co_flags & 0x2:                       # a function; a class body runs on import
                yield item
            yield from _functions(item)


def _condition(source: List[str], at: dis.Positions) -> str:
    """The words of the condition a jump decides on."""
    first, last = at.lineno - 1, at.end_lineno - 1
    rows = [row.encode() for row in source[first:last + 1]]
    rows[-1] = rows[-1][:at.end_col_offset]
    rows[0] = rows[0][at.col_offset:]
    return " ".join(b" ".join(rows).decode().split())


def _verdict(jump: dis.Instruction, jumped: bool) -> str:
    if jump.opname == "FOR_ITER":
        return "nothing ever in"
    if jump.opname.endswith("NONE"):
        return "never None" if jumped == jump.opname.endswith("NOT_NONE") else "always None"
    return "never false" if jumped == jump.opname.endswith("TRUE") else "never true"


def _behind(steps: List[dis.Instruction], offset: int, unplayed: Set[int]) -> Set[int]:
    """The unplayed lines one gets to from `offset` before any line that was played."""
    at = {step.offset: index for index, step in enumerate(steps)}
    lines: Set[int] = set()
    todo, done = [at[offset]], set()
    while todo:
        index = todo.pop()
        step = steps[index]
        if index in done or (step.positions.lineno is not None and step.positions.lineno not in unplayed):
            continue
        done.add(index)
        if step.positions.lineno is not None:
            lines.add(step.positions.lineno)
        if "JUMP" in step.opname or step.opname in ("FOR_ITER", "SEND"):
            todo.append(at[step.argval])
        if step.opname not in ("RETURN_VALUE", "RETURN_CONST", "RAISE_VARARGS", "RERAISE", "JUMP_FORWARD", "JUMP_BACKWARD",
                               "JUMP_BACKWARD_NO_INTERRUPT") and index + 1 < len(steps):
            todo.append(index + 1)
    return lines


def gaps(seen: Set[Seen]) -> List[Tuple[str, int]]:
    """Every way never taken, as `file | function | what`, with its line for the reader."""
    found: List[Tuple[str, int]] = []
    ways: Dict[tuple, Set[int]] = {}
    for row in seen:
        if row[3] == "branch":
            ways.setdefault((*row[:3], row[4]), set()).add(row[5])
    for path in sorted(SRC.glob("*.py")):
        file = _moved(str(path))
        if not file:
            continue
        text = path.read_text(encoding="utf-8")
        source = text.splitlines()
        for code in _functions(compile(text, str(path), "exec")):
            here = (file, code.co_firstlineno, code.co_qualname)
            lines = sorted({line for _, line in dis.findlinestarts(code) if line and line != code.co_firstlineno})
            unplayed = {line for line in lines if (*here, "line", line, 0) not in seen}
            if lines and len(unplayed) == len(lines):
                found.append((f"{file} | {code.co_qualname} | never called", code.co_firstlineno))
                continue
            steps = list(dis.get_instructions(code))
            explained: Set[int] = set()
            for jump, following in zip(steps, steps[1:]):
                went = ways.get((*here, jump.offset), set())
                line = jump.positions.lineno
                if len(went) != 1 or line in unplayed or not (jump.opname.startswith("POP_JUMP") or jump.opname == "FOR_ITER"):
                    continue
                jumped = went != {following.offset}
                if source[line - 1].strip().startswith("except"):
                    continue                              # an error of another kind would be caught by nobody
                if jump.opname == "FOR_ITER" and not jumped:
                    continue                              # a loop that never ran dry is no gap
                explained |= _behind(steps, following.offset if jumped else jump.argval, unplayed)
                found.append((f"{file} | {code.co_qualname} | {_verdict(jump, jumped)}: {_condition(source, jump.positions)}", line))
            for step in steps:                            # what no condition leads to: the handlers of errors
                line = step.positions.lineno
                if line in unplayed and line not in explained:
                    explained |= _behind(steps, step.offset, unplayed)
                    found.append((f"{file} | {code.co_qualname} | {' '.join(source[line - 1].split())}", line))
    return found
