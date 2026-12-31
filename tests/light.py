"""Shared by tests that need a hostile fleet the player can already see."""


def see_launches(program) -> None:
    """Skip to the generation in which the light of every launch so far has reached Earth."""
    program.generation = max([program.generation] + [e["detect_gen"] for e in program.pending_launches])
    program._reveal_launches()
