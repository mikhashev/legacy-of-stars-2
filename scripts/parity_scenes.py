"""Situations the played games do not come to, staged one by one for `record_parity.py`.

Each scene arranges a game that has just begun and answers with the calls to make in it. The
arranging is not recorded: the game is saved, and what is compared starts from that save. What a
scene is for stands in `parity_gaps.txt` only when a way is left open; here the name says it.
"""
import json
import random
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from src import civ_timeline, demo_scenario, discoveries, web_api
from src import legacy_of_stars_v3 as engine
from src.genesis_project import SPACEFLIGHT_AGE, SeededWorld, ark_arrival_generation
from src.wow_signal_event import create_wow_source_system

Call = Tuple[str, Any]
Program = engine.ContactProgram
Stage = civ_timeline.CivilizationStage
ON: Call = ("advance_generation", {})

#: Whole numbers as text: Python's `int()` and JavaScript's `parseInt` and `Number` read them differently.
NUMBERS = (" 1 ", "+1", "0x1", " 0 ", "+0", "-0", "0_0", "\u0660", "\u00a00\u2003", "\uff10", "00", "0e0", "0x0", "0b0", "0.0", "0n", "", " ", "_0", "0_",
           "+ 0", "1 2", "\ufeff0", "\x1c0", "-1", "1e0", "9007199254740993", "9" * 30, 0, -0.0, 0.0, 1.5, 1e21, 2 ** 53 + 1, 10 ** 30,
           True, False, None, [], [0], {})


def neighbour_of(program: Program) -> engine.StarSystem:
    """The star a situation is staged at: the nearest one an ark could be sent to."""
    return min((star for star in program.star_systems.values() if str(star.spectral_type).startswith(("G", "K", "M"))),
               key=lambda star: star.distance)


def others(program: Program) -> List[engine.StarSystem]:
    near = neighbour_of(program)
    return [star for star in program.star_systems.values() if star is not near]


def rich(program: Program, generation: int = 15) -> None:
    program.generation, program.research_points, program.funding, program.public_support = generation, 50000, 90, 90
    program.action_points = program.max_action_points = 6


def settle(star: engine.StarSystem, strategy: str, stage: Stage = Stage.DIGITAL, deception: float = 0.0, knowledge: int = 50,
           since: int = 0) -> None:
    """Somebody lives there, always the same: from the year `since` on."""
    star._clear_civilization()
    star.has_civilization, star.true_strategy, star.civilization_stage = True, strategy, stage
    star.civilization_type, star.civilization_age, star.deception_level = "biological_pure", engine.START_YEAR - since, deception
    star.civilization_attitude, star.knowledge = 0.5, knowledge
    star.set_static_timeline(since)


def bury(star: engine.StarSystem, archive: bool, knowledge: int = 70, lived: int = 3000) -> None:
    star._clear_civilization()
    star.has_civilization = star.is_extinct = True
    star.has_swan_song, star.extinct_years_ago, star.civilization_age = archive, 400, lived
    star.civilization_type, star.true_strategy, star.knowledge = "biological_pure", None, knowledge
    died = engine.START_YEAR - 400
    star.timeline = civ_timeline.CivTimeline(
        died - lived, civ_timeline.CivState(True, Stage.DIGITAL, "L", 0.5, "biological_pure"),
        [civ_timeline.CivEvent(died, "extinct", {"has_swan_song": archive})])


def empty(star: engine.StarSystem, knowledge: int = 30) -> None:
    star._clear_civilization()
    star.has_civilization, star.knowledge = False, knowledge


def add_star(program: Program, kind: str) -> engine.StarSystem:
    """The nearest star of the catalogue whose spectral type begins so."""
    entry = next(row for row in program.catalog if str(row["spectral_type"]).startswith(kind) and row["name"] not in program.star_systems)
    program.undiscovered.remove(entry["name"])
    return program.add_star_system(entry, announce=False)


# ------------------------------------------------------------------ technologies
def research_refused(program: Program) -> List[Call]:
    rich(program)
    return [("research_tech", {"tech": tech}) for tech in
            ("arecibo_telescope", "hybrid_civilization", "consciousness_upload", "orbital_defense_grid", "deep_space_network")]


def research_discounted(program: Program) -> List[Call]:
    rich(program)
    program.research_points, program.swan_song_manager.next_tech_discount = 40, 0.25
    return [("research_tech", {"tech": "seti_at_home"}), ON, ON, ("research_tech", {"tech": "seti_at_home"}),
            ("research_tech", {"tech": "optical_seti"})]


def every_technology(program: Program) -> List[Call]:
    rich(program, 31)
    calls: List[Call] = []
    done = {tech.id for tech in program.technologies.values() if tech.researched}
    while len(done) < len(program.technologies):
        for tech in program.technologies.values():
            if tech.id not in done and all(need in done for need in tech.prerequisites):
                done.add(tech.id)
                calls.append(("research_tech", {"tech": tech.id}))
                if tech.doctrine_choice:
                    calls += [("choose_doctrine", {"tech": tech.id, "choice": 2}), ("choose_doctrine", {"tech": tech.id, "choice": -1}),
                              ("undo", {}), ("research_tech", {"tech": tech.id}), ("choose_doctrine", {"tech": tech.id, "choice": "1"})]
    return [*calls, ("choose_doctrine", {"tech": "ska_telescope", "choice": 0}), ("consult_advisor", {}), ("summary", {}), ON, ON]


def advisor(support: float, funding: float, generation: int) -> Callable[[Program], List[Call]]:
    def arrange(program: Program) -> List[Call]:
        rich(program, generation)
        program.public_support, program.funding, program.ai_advisor_unlocked = support, funding, True
        near, far = neighbour_of(program), others(program)
        settle(near, "L", knowledge=70)
        bury(far[0], archive=True)
        bury(far[1], archive=False, knowledge=30)
        empty(far[2])
        return [("consult_advisor", {}), ("consult_advisor", {}), ("send_message", {"system": near.name, "text": "x"}), ON,
                ("consult_advisor", {}), ON, ("consult_advisor", {})]
    return arrange


def advisor_content(program: Program) -> List[Call]:
    """Nothing left to recommend: every star studied, and the contacts made."""
    rich(program)
    program.ai_advisor_unlocked = True
    for index, star in enumerate(program.star_systems.values()):
        settle(star, "LB")
        star.received_messages = ["hello"] * (index % 2 + 1)
    return [("consult_advisor", {}), ("summary", {}), ON, ("summary", {})]


# ------------------------------------------------------------------ the sky
def first_signals(program: Program) -> List[Call]:
    """Somebody begins to transmit where the sky was quiet, and somebody falls silent for good."""
    near, far = neighbour_of(program), others(program)[0]
    rich(program, 2)
    settle(near, "L", Stage.EARLY_RADIO, since=program.current_year + 30 - round(near.distance))
    settle(far, "L")
    far.timeline.events = [civ_timeline.CivEvent(program.current_year + 30 - round(far.distance), "extinct", {"has_swan_song": False})]
    return [("focus_research", {"system": near.name}), ("focus_research", {"system": far.name}), ON, ON, ON,
            ("focus_research", {"system": near.name}), ("focus_research", {"system": far.name}), ON]


def explained_late(program: Program) -> List[Call]:
    """A letter to people who die a year before it comes: nobody on Earth may know until the light of
    their death is here, and every generation until then is looked at."""
    rich(program)
    entry = next(row for row in program.catalog if 55 < row["distance"] < 70 and row["name"] not in program.star_systems)
    program.undiscovered.remove(entry["name"])
    far = program.add_star_system(entry, announce=False)
    settle(far, "LR")
    there = round(far.distance)
    far.timeline.events = [civ_timeline.CivEvent(program.current_year + there - 1, "extinct", {"has_swan_song": True})]
    return [("focus_research", {"system": far.name}), ("send_message", {"system": far.name, "text": "Hello"}), *[ON, ("respond_event", {"choice": 0})] * (2 * there // 25 + 2)]


def dossiers(knowledge: int) -> Callable[[Program], List[Call]]:
    """The same five stars at one level of study: alive, past radio, silent with and without an archive, empty."""
    def arrange(program: Program) -> List[Call]:
        rich(program)
        far = others(program)
        settle(neighbour_of(program), "LR", Stage.POST_BIOLOGICAL, knowledge=knowledge)
        bury(far[0], archive=False, knowledge=knowledge)
        bury(far[1], archive=True, knowledge=knowledge)
        settle(far[2], "L", Stage.PRE_RADIO, knowledge=knowledge)
        empty(far[3], knowledge)
        names = list(program.star_systems)
        return [*(("focus_research", {"system": name}) for name in names), ON,
                *(("send_message", {"system": name, "text": "Hello"}) for name in names), ON,
                *(("listen_swan_song", {"system": name}) for name in names), ON]
    return arrange


def post_biological(program: Program) -> List[Call]:
    """A mind past biology, before we can address it and after."""
    near = neighbour_of(program)
    rich(program)
    settle(near, "LB", Stage.POST_BIOLOGICAL, knowledge=10)
    program.technologies["stellar_engineering"].researched = program.technologies["ai_strategic_advisor"].researched = True
    letter = ("send_message", {"system": near.name, "text": "Hello"})
    return [letter, ("focus_research", {"system": near.name}), ("focus_research", {"system": near.name}),
            ("focus_research", {"system": near.name}), letter, ("research_tech", {"tech": "post_biological_transition"}), letter, ON, ON, ON]


def scans(program: Program) -> List[Call]:
    rich(program)
    near, far = neighbour_of(program), others(program)
    bury(near, archive=True, lived=150000)
    bury(far[0], archive=False)
    bury(far[1], archive=True, knowledge=20)
    settle(far[2], "L", knowledge=40)
    empty(far[3], 15)
    program.action_points = 5
    scan = [("listen_swan_song", {"system": star.name}) for star in (far[3], far[2], near, near, far[0], far[1], far[1], far[1], far[1])]
    nobody = {"system": far[3].name}
    return [scan[0], ("focus_research", nobody), *scan, ("summary", {}), ON, *scan, ("summary", {})]   # one look more, and it is known well enough


def silent_this_year(program: Program) -> List[Call]:
    """The light of a death that is not a year old yet."""
    rich(program)
    near = neighbour_of(program)
    settle(near, "L", knowledge=70)
    near.timeline.events = [civ_timeline.CivEvent(program.current_year + 25 - round(near.distance), "extinct", {"has_swan_song": False})]
    return [ON, ("focus_research", {"system": near.name}), ON]


def no_catalogue_left(program: Program) -> List[Call]:
    rich(program)
    program.undiscovered = program.undiscovered[-1:]
    return [ON] * 12


# ------------------------------------------------------------------ attacks
def hostile_neighbour(program: Program, stage: Stage = Stage.DIGITAL, strategy: str = "LA", deception: float = 0.0) -> engine.StarSystem:
    rich(program, 12)
    near = neighbour_of(program)
    settle(near, strategy, stage, deception)
    return near


def overwhelmed(saved_by: str) -> Callable[[Program], List[Call]]:
    """A fleet two levels above us, and what stands between it and the end."""
    def arrange(program: Program) -> List[Call]:
        near = hostile_neighbour(program, Stage.INTERSTELLAR)
        program.has_backup_colonies, program.ultimate_survival = saved_by == "colonies", saved_by == "evacuation"
        program._schedule_attack(near, 14, note=engine.LEAKAGE_NOTE)
        defence = [("defend", {"threat": 0, "defense": "emergency"})] if saved_by == "defenses" else []
        return [*defence, ON, ON, ("summary", {}), ON, ("summary", {}), ("public_outreach", {})]
    return arrange


def shut_down(program: Program) -> List[Call]:
    near = hostile_neighbour(program)
    program.funding = program.public_support = 30
    program._schedule_attack(near, 13)
    return [ON, ("summary", {})]


def defences_refused(program: Program) -> List[Call]:
    near = hostile_neighbour(program)
    program._schedule_attack(near, 12)          # it is here already
    program._schedule_attack(near, 16, "laser_sail_probe")
    program.von_neumann_defense_bonus = 0.7
    late = [("defend", {"threat": 0, "defense": defense}) for defense in web_api.DEFENSES]
    numbers = [("defend", {"threat": number, "defense": "evacuate"}) for number in NUMBERS]
    words = [("defend", {"threat": 1, "defense": word}) for word in ("pray", "", None, 1, "EMERGENCY ", "\u0130")]
    spent = [("public_outreach", {})] * 6
    return [*late, *numbers, *words, ("undo", {}), *spent, *(("defend", {"threat": 1, "defense": defense}) for defense in web_api.DEFENSES), ON, ON]


def diplomacy(program: Program) -> List[Call]:
    """A fleet that can be talked back, and now and then is; one too near to be overtaken."""
    near = hostile_neighbour(program, strategy="LBA", deception=0.1)
    far = program.add_star_system(next(row for row in program.catalog if row["distance"] > 60), announce=False)
    settle(far, "LBA")
    calls: List[Call] = []
    for _ in range(6):
        program._schedule_attack(near, 30)
        calls.append(("defend", {"threat": 0, "defense": "diplomacy"}))
        calls.append(("defend", {"threat": 1, "defense": "diplomacy"}))
    program._schedule_attack(far, 14)
    return [*calls[:6], ("defend", {"threat": 6, "defense": "diplomacy"}), ("@reload", {}), ON, *calls[6:], ON, ON]


def information_attack(source: str, support: int = 90, funding: int = 90) -> Callable[[Program], List[Call]]:
    """A signal meant to harm, from one who is still hostile when it lands, or no longer there."""
    def arrange(program: Program) -> List[Call]:
        near = hostile_neighbour(program)
        if source == "changed":
            settle(near, "L")
        if source == "dead":
            bury(near, archive=False)
        program.funding, program.public_support = funding, support
        program.pending_info_attacks = [[near.name, 13], [near.name, 15], [near.name, 15], [near.name, 16], ["No Such Star", 13]]
        return [ON, ON, ON, ON, ("summary", {})]
    return arrange


def overheard(program: Program) -> List[Call]:
    """Hostile listeners inside our leakage and one beyond it; which weapon they choose is a matter of `rng`."""
    settle(neighbour_of(program), "LA", knowledge=0)
    far = max(program.catalog, key=lambda row: row["distance"])
    settle(program.add_star_system(far, announce=False), "LBA", knowledge=0)
    near = neighbour_of(program)
    return [*([ON] * (int(near.distance / 0.05 / 25) + 4))]


def sent(star: str, seen: int) -> Dict[str, Any]:
    return {"system": star, "detect_gen": seen, "arrival_gen": seen + 3, "source_stage": "DIGITAL", "attack_type": "fleet", "note": "", "launch_year": None}


def sent_by_strangers(program: Program) -> List[Call]:
    """What stars we never listed have sent us, on its way when the game was saved."""
    rich(program)
    program.pending_launches, program.pending_info_attacks = [sent(program.undiscovered[0], 17)], [[program.undiscovered[1], 16]]
    return [ON, ("@reload", {}), *[ON] * 6, ("summary", {})]


def chosen_weapon(kind: str) -> Callable[[Dict[str, Any]], int]:
    """The first number whose stream makes `overheard` choose that weapon at once."""
    def find(save: Dict[str, Any]) -> int:
        for number in range(5000):
            session = web_api.GameSession()
            random.seed(number)
            session.load(json.dumps({"format_version": 1, "program": save}))
            session.perform("advance_generation")
            if kind in [row["attack_type"] for row in session.program.pending_launches]:
                return number
        raise AssertionError(f"no stream makes them choose {kind}")
    return find


# ------------------------------------------------------------------ arks
def arks_refused(program: Program) -> List[Call]:
    rich(program, 40)
    program.genesis.unlocked = True
    near, far = neighbour_of(program), others(program)
    empty(near)
    settle(far[0], "L")
    empty(far[1], 10)
    white = next(star for star in far if str(star.spectral_type).startswith("M") and star is not far[0] and star is not far[1])
    empty(white)
    giant = add_star(program, "K0III")
    source = create_wow_source_system(program)
    send = lambda star: ("genesis_seed", {"system": star.name})      # noqa: E731
    return [send(giant), send(source), send(far[1]), send(far[0]), send(near), send(white), ON, send(near), send(white), ON,
            ("genesis_seed", {"system": "No Such Star"}), ("genesis_seed", {}), ("summary", {})]


def ark_too_dear(**spent: float) -> Callable[[Program], List[Call]]:
    def arrange(program: Program) -> List[Call]:
        rich(program, 40)
        program.genesis.unlocked = True
        empty(neighbour_of(program))
        for name, value in spent.items():
            setattr(program, name, value)
        return [("genesis_seed", {"system": neighbour_of(program).name}), ON]
    return arrange


def grown_colony(program: Program) -> List[Call]:
    """A colony so far away that its greeting is centuries on the way, saved and loaded while it is."""
    rich(program, 200)
    entry = next(row for row in program.catalog if row["distance"] > 60 and str(row["spectral_type"]).startswith("G"))
    star = program.add_star_system(entry, announce=False)
    empty(star)
    star.is_seeded, program.genesis.unlocked, program.integration.integration_level = True, True, 0.9
    world = SeededWorld(star.name, 100, 201 - SPACEFLIGHT_AGE)
    world.evolution_stage = 3
    program.genesis.seeded_worlds[star.name] = world
    return [ON, ("@reload", {}), ("summary", {}), ON, ("@reload", {}), ON, ON, ON, ("summary", {})]


def friendly_colony(save: Dict[str, Any]) -> int:
    for number in range(100):
        session = web_api.GameSession()
        random.seed(number)
        session.load(json.dumps({"format_version": 1, "program": save}))
        session.perform("advance_generation")
        if any(world.pending_greeting for world in session.program.genesis.seeded_worlds.values()):
            return number
    raise AssertionError("no stream makes the colony a friend")


def ark_in_the_demo(program: Program) -> List[Call]:
    """It lands in the last generation, so the list of what is still on the way holds it and then does not."""
    flight = ark_arrival_generation(0, neighbour_of(program).distance)
    rich(program, 12 - flight)
    program.scenario, program.scenario_last_generation, program.genesis.unlocked = demo_scenario.SCENARIO_ID, 12, True
    empty(neighbour_of(program))
    return [("genesis_seed", {"system": neighbour_of(program).name}), *[ON] * (flight + 1), ("summary", {})]


# ------------------------------------------------------------------ crises and the end
def unregistered(program: Program) -> List[Call]:
    """A game from before the register of discoveries: its questions are never asked there."""
    entries = [entry["question"] for entry in discoveries.register().values() if "question" in entry]
    rich(program, min(entry["generations"][0] for entry in entries))
    for tech in program.technologies.values():
        tech.researched = True
    program.discoveries = []
    return [ON, ("respond_event", {"choice": 0})] * 6


def mirror_behind_a_giant(program: Program) -> List[Call]:
    """The nearest star still to be found is one nobody could live at."""
    calls = mirror_without_a_star(program)
    names = [next(row["name"] for row in program.catalog if str(row["spectral_type"]).startswith(kind)) for kind in ("K0III", "G0V")]
    program.undiscovered = names
    for tech in program.technologies.values():
        tech.researched = True
    return calls


def mirror_beside_a_sender(program: Program) -> List[Call]:
    """The nearest star still to be found has already sent a fleet: nobody like us calls from there."""
    calls = mirror_without_a_star(program)
    program.undiscovered = [next(row["name"] for row in program.catalog if str(row["spectral_type"]).startswith(kind)) for kind in ("K2V", "G0V")]
    program.pending_launches = [sent(program.undiscovered[0], program.generation + 3)]
    for tech in program.technologies.values():
        tech.researched = True
    return calls


def mirror_without_a_star(program: Program) -> List[Call]:
    """Somebody like us calls when no star is left within the reach of our telescopes."""
    rich(program, 40)
    event = next(event for event in program.philosophical_events.events.values()
                 if any(choice["effects"].get("special") == "mirror_contact_attempt" for choice in event.choices))
    program.undiscovered = program.undiscovered[-2:]
    for tech in program.technologies.values():
        tech.researched = tech.researched and tech.category != "Detection"
    event.has_triggered, program.pending_philosophical_event = True, event
    choice = next(index for index, row in enumerate(event.choices) if row["effects"].get("special") == "mirror_contact_attempt")
    return [("respond_event", {"choice": choice}), ("undo", {}), ("respond_event", {"choice": choice}), ("@reload", {}), ON, ON, ON, ON]


def hostile_mirror(save: Dict[str, Any]) -> int:
    for number in range(100):
        session = web_api.GameSession()
        random.seed(number)
        session.load(json.dumps({"format_version": 1, "program": save}))
        session.perform("respond_event", json.dumps({"choice": 0}))
        if session.program.pending_launches:
            return number
    raise AssertionError("no stream makes the mirror an enemy")


def nobody_decides(program: Program) -> List[Call]:
    """Somebody is there and holds to no strategy."""
    rich(program)
    near = neighbour_of(program)
    settle(near, "L")
    near.true_strategy = None
    near.set_static_timeline(0)
    return [("send_message", {"system": near.name, "text": "Hello"}), ("summary", {}), ON, ON]


def crisis_waits(program: Program) -> List[Call]:
    """A question hangs: the generation cannot end, and no number but one of the answers will do."""
    rich(program, 20)
    event = next(iter(program.philosophical_events.events.values()))
    event.has_triggered, program.pending_philosophical_event = True, event
    answers: List[Call] = []
    for number in NUMBERS:
        answers += [("respond_event", {"choice": number}), ("undo", {})]
    return [ON, ("public_outreach", {}), ON, *answers, ("respond_event", {"choice": 0}), ("respond_event", {"choice": 0}), ON]


def many_steps_back(program: Program) -> List[Call]:
    rich(program)
    program.action_points = program.max_action_points = 30
    return [("focus_research", {"system": neighbour_of(program).name})] * 24 + [("undo", {})] * 22 + [ON, ("undo", {})]


def demo_refused_before_a_doctrine(program: Program) -> List[Call]:
    """A demo that cannot be replayed clears what the research said, so the doctrine speaks alone (Zcode #151)."""
    rich(program)
    tech = next(tech for tech in program.technologies.values() if tech.doctrine_choice)
    for other in program.technologies.values():
        other.researched = other is not tech
    return [("research_tech", {"tech": tech.id}), ("demo_replay", {"generation": 99}), ("choose_doctrine", {"tech": tech.id, "choice": 0})]


def both_victories(program: Program) -> List[Call]:
    """Won twice, and then lost."""
    near = hostile_neighbour(program)
    program.victory, program.fermi_evidence["great_filter_evidence"] = True, 14
    program.funding = program.public_support = 30
    program._schedule_attack(near, 14)
    return [ON, ("summary", {}), ON, ("summary", {})]


def one_victory(field: str) -> Callable[[Program], List[Call]]:
    def arrange(program: Program) -> List[Call]:
        near = hostile_neighbour(program)
        setattr(program, field, True)
        program.funding = program.public_support = 30
        program._schedule_attack(near, 13)
        return [ON, ("summary", {})]
    return arrange


Arrange = Callable[[Program], List[Call]]
SCENES: Dict[str, Arrange] = {
    "research-refused": research_refused, "research-discounted": research_discounted, "every-technology": every_technology,
    "advisor-poor": advisor(25, 25, 15), "advisor-middling": advisor(45, 45, 28), "advisor-content": advisor_content,
    "first-signals": first_signals, "explained-late": explained_late, "dossiers-10": dossiers(10), "dossiers-30": dossiers(30), "dossiers-90": dossiers(90),
    "post-biological": post_biological, "scans": scans, "silent-this-year": silent_this_year, "no-catalogue-left": no_catalogue_left,
    **{f"overwhelmed-{saved_by}": overwhelmed(saved_by) for saved_by in ("nothing", "defenses", "colonies", "evacuation")},
    "shut-down": shut_down, "defences-refused": defences_refused, "diplomacy": diplomacy,
    "information-attack": information_attack("hostile"), "information-attack-fatal": information_attack("hostile", support=24),
    "information-attack-unpaid": information_attack("hostile", funding=15),
    "information-attack-changed": information_attack("changed"), "information-attack-dead": information_attack("dead"),
    "arks-refused": arks_refused, "ark-without-points": ark_too_dear(research_points=100), "ark-without-funding": ark_too_dear(funding=10),
    "ark-without-actions": ark_too_dear(action_points=0),
    "grown-colony": grown_colony, "ark-in-the-demo": ark_in_the_demo, "mirror-without-a-star": mirror_without_a_star,
    "hostile-mirror": mirror_without_a_star,
    "mirror-behind-a-giant": mirror_behind_a_giant, "mirror-beside-a-sender": mirror_beside_a_sender, "unregistered": unregistered,
    "nobody-decides": nobody_decides, "crisis-waits": crisis_waits, "many-steps-back": many_steps_back,
    "demo-refused-before-a-doctrine": demo_refused_before_a_doctrine, "won-twice": both_victories,
    "won-contact": one_victory("victory"), "won-fermi": one_victory("philosophical_victory"),
    "sent-by-strangers": sent_by_strangers, "overheard-laser_sail_probe": overheard, "overheard-fusion_strike": overheard,
}
#: Scenes whose stream has to be looked for, instead of the number all others begin with.
STREAMS: Dict[str, Callable[[Dict[str, Any]], int]] = {
    "grown-colony": friendly_colony, "hostile-mirror": hostile_mirror,
    **{f"overheard-{kind}": chosen_weapon(kind) for kind in ("laser_sail_probe", "fusion_strike")}}


# ------------------------------------------------------------------ saves of earlier versions, and worse
def _played() -> Dict[str, Any]:
    """A save with something in every part of it."""
    session = web_api.GameSession()
    session.new_game(seed=71)
    session.perform("wow_reply", json.dumps({"text": "Hello"}))
    program = session.program
    near = hostile_neighbour(program)
    far = others(program)
    bury(far[0], archive=True)
    settle(far[1], "LB")
    program._observe_system(far[0])
    session.perform("send_message", json.dumps({"system": far[1].name, "text": "one"}))
    session.perform("focus_research", json.dumps({"system": far[1].name}))
    program._schedule_attack(near, 20)
    program.pending_launches = [{"system": near.name, "detect_gen": 14, "arrival_gen": 18, "source_stage": "DIGITAL",
                                 "attack_type": "fleet", "note": engine.MESSAGE_NOTE, "launch_year": 2270}]
    program.genesis.unlocked = True
    empty(far[2])
    session.perform("genesis_seed", json.dumps({"system": far[2].name}))
    program.active_doctrines = ["Gentle Guidance (a doctrine of an earlier version)"]
    return json.loads(json.dumps(program.to_dict()))


def _old(save: Dict[str, Any]) -> Dict[str, Any]:
    """As version 1.0 wrote it: letters as pairs, no histories, no references, the ark already there."""
    for name in ("civ_seed_base", "scenario", "pending_info_attacks", "scanned_for_swan_song", "discoveries", "probes", "fermi_evidence",
                 "generation_log", "game_over_reason_ref", "achievements"):
        del save[name]
    for star in save["star_systems"]:
        for name in ("timeline", "observations", "pending_response_refs", "received_refs", "is_seeded", "has_detected_earth"):
            star.pop(name, None)
        star["messages_sent"] = [[letter["text"], letter["generation"]] for letter in star["messages_sent"]]
        star["pending_responses"], star["received_messages"] = [["An answer.", 14]], ["An earlier answer."]
    save["pending_trap_attacks"] = [{key: row[key] for key in ("system", "detect_gen", "arrival_gen")} for row in save.pop("pending_launches")]
    for warning in save["pending_attack_warnings"]:
        for name in ("launch_year", "source_stage_name", "detected_gen", "attack_type", "defense_multiplier", "defensive_actions_taken"):
            del warning[name]
    for world in save["genesis"]["worlds"]:
        for name in ("arrival_gen", "resolved", "outcome"):
            del world[name]
    return save


def _bare(save: Dict[str, Any]) -> Dict[str, Any]:
    """Only what a save cannot do without. (One without a seed goes on by chance and cannot be compared.)"""
    return {"seed": 71, "state": {"generation": 5, "game_over": False}, "star_systems": [{"name": star["name"], "distance": star["distance"]}
                                                                          for star in save["star_systems"][:3]]}


def _foreign(save: Dict[str, Any]) -> Dict[str, Any]:
    """Names this version does not know."""
    save["scenario"] = {"id": "another_story", "last_generation": 3}
    save["state"]["no_such_field"] = save["flags"]["no_such_flag"] = 1
    save["undiscovered"] += ["No Such Star", save["star_systems"][0]["name"]]
    save["technologies"]["no_such_technology"] = {"researched": True}
    save["technologies"]["genetic_pacification"] = {"researched": True, "chosen_doctrine": "By another name"}
    world = {"system_name": "No Such Star", "seed_gen": 1, "arrival_gen": 14 - SPACEFLIGHT_AGE, "evolution_stage": 3}
    save["genesis"]["worlds"] += [world, {**world, "system_name": "Nor This One", "pending_greeting": "Hello.", "greeting_arrival_gen": 14}]
    save["pending_attack_warnings"].append({**save["pending_attack_warnings"][0], "source": "No Such Star"})
    save["pending_launches"] += [{**save["pending_launches"][0], "system": "No Such Star"}, {**save["pending_launches"][0], "note": "By hand."}]
    save["discoveries"].append("no_such_discovery")
    save["probes"].append({"discovery": "no_such_discovery", "distance_ly": 5, "report_gen": 14})
    save["fermi_evidence"]["no_such_evidence"] = save["stats"]["no_such_count"] = 1
    save["philosophical_events"]["events"]["no_such_event"] = {"has_triggered": True}
    save["generation_log"] += ["not a row"]
    for star in save["star_systems"]:
        for letter in star["messages_sent"]:
            letter["fate"] = "no_such_fate"
    return save


def _wow_without_source(save: Dict[str, Any]) -> Dict[str, Any]:
    save["star_systems"] = [star for star in save["star_systems"] if not star["is_wow_source"]]
    return save


def _over_without_reason(save: Dict[str, Any]) -> Dict[str, Any]:
    save["state"]["game_over"], save["state"]["game_over_reason"], save["game_over_reason_ref"] = True, "", None
    return save


def _stageless(save: Dict[str, Any]) -> Dict[str, Any]:
    """A fleet of an old save whose makers are gone: how far they had come stands nowhere."""
    for warning in save["pending_attack_warnings"]:
        warning["source_stage_name"], warning["launch_year"], warning["arrival_gen"] = None, None, 15
        for star in save["star_systems"]:
            if star["name"] == warning["source"]:
                star.update(civilization_stage=None, true_strategy=None, is_extinct=True, extinct_years_ago=50)
                del star["timeline"]
    return save


def _swallowed_crisis(save: Dict[str, Any]) -> Dict[str, Any]:
    save["pending_philosophical_event"], save["star_systems"][0]["civilization_stage"] = "no_such_event", None
    return save


SAVES: Dict[str, Callable[[Dict[str, Any]], Dict[str, Any]]] = {
    "whole": lambda save: save, "old": _old, "bare": _bare, "foreign": _foreign, "without-the-source": _wow_without_source,
    "over-without-reason": _over_without_reason, "unknown-crisis": _swallowed_crisis, "stageless": _stageless,
}


#: One save of every published version, written by that version itself (tests/data/saves/README.md).
RELEASES = {path.stem: path for path in sorted((Path(__file__).resolve().parents[1] / "tests" / "data" / "saves").glob("*.json"))}


def saved(name: str) -> Dict[str, Any]:
    if name in RELEASES:
        return json.loads(RELEASES[name].read_text(encoding="utf-8"))["program"]
    return SAVES[name](_played())


def _file(program: Any) -> str:
    return json.dumps({"format_version": 1, "program": program})


def _never_shown() -> str:
    """A save that is read and of which no view can be made: a living people at no stage at all."""
    save = _bare(_played())
    save["star_systems"][0].update(has_civilization=True, civilization_stage=None, knowledge=100, is_extinct=False)
    return _file(save)


#: The calls made before there is a game, and the saves that are none.
NO_GAME: List[Tuple[str, Any]] = [
    ("help", {}), ("summary", {}), ("no_such_action", {}), ("@reload", {}), ("demo_replay", {}), ("demo_replay", {"generation": 99}),
    ("demo_replay", {"generation": "x"}), ("demo_replay", "{not json"),
    *(("@load", text) for text in ("5", "[]", "null", "{}", '{"program": {}}', '{"format_version": 2, "program": {}}',
                                   '{"format_version": "1", "program": {}}', "", "{", '{"format_version": 1, "program": {"seed": 7',
                                   "{'format_version': 1}", '{"format_version": 1, "program": {}} and more',
                                   *map(_file, ({}, 5, None, [], "program", {"seed": 7, "state": 5}, {"seed": 7, "state": {}, "star_systems": {}},
                                                {"seed": 7, "state": {"generation": 5}, "star_systems": [{"name": "Nowhere"}]},
                                                {"seed": 7, "state": {"generation": 5}, "star_systems": [5]})))),
    ("@new_game", {"scenario": "no_such_scenario"}), ("@new_game", {"world": "no_such_world"}), ("help", {}), ("demo_replay", {"generation": 3}), ("help", {}), ("undo", {}),
    ("@new_game", {"seed": 9}), ("wow_silent", {}), ("undo", {}), ("undo", {}), ("wow_reply", {"text": None}), ("undo", {}),
    ("wow_reply", {"text": 5}), ("@load", '{"program": {}}'), ("@load", _never_shown), ("wow_silent", {}), ("@new_game", {"seed": 0}), ("undo", {}),
    ("@new_game", {"seed": 5, "scenario": "first_300_years"}), ("wow_silent", {}), ON, ("@reload", {}), ON,
]
