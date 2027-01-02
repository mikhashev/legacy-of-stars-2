"""
Genesis Ark Program for Legacy of Stars
Send arks - frozen embryos, engineered organisms and machine guardians - to sterile worlds
and watch what grows there over the generations. Unlocked by the Genesis Ark Program technology.

Mechanics:
- Launching an ark costs research points, funding and one action point; one launch per generation.
- The ark crosses at 0.05c, because it has to stop: it is in transit for centuries.
- After landing the colony develops: founded -> self-sustaining -> industrial -> spaceflight.
  Earth hears of each step when its light is here.
- A spacefaring creation becomes a real civilization: an ally that greets its makers
  (counts as a contact), or a paranoid rival that launches a fleet at Earth (Dark Forest risk).
"""
import logging
import math
import random
from typing import Dict, Optional, Tuple

from . import textkeys

STAGE_NAMES = ["In transit", "Colony founded", "Self-sustaining", "Industrial", "Spaceflight"]
#: Knowledge a system must be studied to before an ark may be aimed at it - the same threshold
#: `StarSystem.describe_civilization` reveals whether anyone lives there. Mirrors
#: `ContactProgram.genesis_targets`, which filters the offered list by it.
GENESIS_KNOWLEDGE_REQUIRED = 20
SELF_SUSTAINING_AGE = 10   # generations after the ark lands
INDUSTRIAL_AGE = 25
SPACEFLIGHT_AGE = 40
ARK_SPEED_C = 0.05         # what carries an ark has to stop there; spec/TimeSpec.lean
FLEET_SPEED_C = 0.10       # a young civilization's warships, fraction of light speed


def ark_arrival_generation(seed_gen: int, distance: float) -> int:
    """Generation the ark reaches a system `distance` light-years away at 0.05c."""
    # In hundredths of a light-year, 125 a generation: 12.5 / 0.05 is not a whole number in floats.
    return seed_gen + math.ceil(round(float(distance) * 100) / 125)


def fleet_travel_generations(distance: float) -> int:
    """Generations a seeded world's fleet needs to cross `distance` light-years at 0.1c, rounded up."""
    return max(1, math.ceil((float(distance) / FLEET_SPEED_C) / 25))


def news_generations(distance: float) -> int:
    """Generations until light from `distance` light-years away is here."""
    return max(1, math.ceil(float(distance) / 25))


class SeededWorld:
    """Represents a world seeded by Earth"""

    def __init__(self, system_name: str, seed_gen: int, arrival_gen: Optional[int] = None):
        self.system_name = system_name
        self.seed_gen = seed_gen
        # When the ark lands. Every developmental milestone is counted from this generation.
        self.arrival_gen = seed_gen if arrival_gen is None else arrival_gen
        # Index into STAGE_NAMES: how far along it is as Earth knows, one light-time behind the truth.
        self.evolution_stage = 0
        self.is_hostile = False
        self.is_destroyed = False
        self.resolved = False     # reached spaceflight and chose a side
        self.outcome: Optional[str] = None  # "ally" | "hostile"
        # What it has to tell its makers crosses the gap at light speed: an ally's greeting, or
        # the news that it has turned on us. Its text, and when Earth hears it.
        self.pending_greeting: Optional[str] = None
        self.greeting_arrival_gen: Optional[int] = None

    def get_age_since_arrival(self, current_gen: int) -> int:
        """Generations since the ark landed; negative while it is still in transit."""
        return current_gen - self.arrival_gen

    @property
    def stage_name(self) -> str:
        return STAGE_NAMES[min(self.evolution_stage, len(STAGE_NAMES) - 1)]

    def to_dict(self) -> Dict:
        data = {
            "system_name": self.system_name,
            "seed_gen": self.seed_gen,
            "arrival_gen": self.arrival_gen,
            "evolution_stage": self.evolution_stage,
            "is_hostile": self.is_hostile,
            "is_destroyed": self.is_destroyed,
            "resolved": self.resolved,
            "outcome": self.outcome,
        }
        if self.pending_greeting is not None:
            data["pending_greeting"] = self.pending_greeting
            data["pending_greeting_ref"] = textkeys.ref(self.pending_greeting)
            data["greeting_arrival_gen"] = self.greeting_arrival_gen
        return data

    def public_dict(self) -> Dict:
        """The world as the player may see it: what is still in flight has not been heard."""
        data = self.to_dict()
        if data.pop("pending_greeting", None) is not None:
            del data["pending_greeting_ref"], data["greeting_arrival_gen"]
            data["resolved"], data["outcome"], data["is_hostile"] = False, None, False
        return data

    @classmethod
    def from_dict(cls, data: Dict) -> "SeededWorld":
        world = cls(data["system_name"], data["seed_gen"],
                    data.get("arrival_gen", data["seed_gen"]))
        world.evolution_stage = data.get("evolution_stage", 0)
        if "arrival_gen" not in data:
            # v1.0 save: stages were Microbial/Complex/Intelligence/Spaceflight (0-3) and the
            # ark was already "there"; shift past the new "In transit" stage 0.
            world.evolution_stage = min(world.evolution_stage + 1, len(STAGE_NAMES) - 1)
        world.is_hostile = data.get("is_hostile", False)
        world.is_destroyed = data.get("is_destroyed", False)
        world.resolved = data.get("resolved", False)
        world.outcome = data.get("outcome")
        # Saves written before the greeting had a travel time have already delivered theirs.
        greeting = data.get("pending_greeting")
        world.pending_greeting = (None if greeting is None
                                  else textkeys.restore(greeting, data.get("pending_greeting_ref")))
        world.greeting_arrival_gen = data.get("greeting_arrival_gen")
        return world


class GenesisProject:
    """Manages the Genesis Project and seeded worlds"""

    def __init__(self):
        self.seeded_worlds: Dict[str, SeededWorld] = {}
        self.unlocked = False
        self.seed_cost_rp = 500
        self.seed_cost_funding = 20
        self.seed_cost_ap = 1
        self.seeds_this_gen = 0  # Limit: 1 seeding action per generation
        logging.info("Genesis Project system initialized")

    # ------------------------------------------------------------------ actions
    def seed_world(self, game, system) -> Tuple[bool, str]:
        """Attempt to seed a star system. Returns (success, player message)."""
        from .legacy_of_stars_v3 import habitability_weight  # local import avoids a circular dependency

        text = textkeys.text
        if not self.unlocked:
            return False, text("message.genesis.locked", "Genesis Project technology not yet researched.")
        if system.name not in game.star_systems:
            return False, text("message.genesis.not_found", "System not found in this galaxy.")
        if self.seeds_this_gen >= 1:
            return False, text("message.genesis.one_per_generation", "Can only seed one world per generation.")
        if getattr(system, "is_wow_source", False):
            return False, text("message.genesis.out_of_range",
                               "Target is 1,800 light-years away: beyond any ark's range.")
        if habitability_weight(system.spectral_type) <= 0:
            return False, text("message.genesis.no_planet",
                               f"No habitable planet: {system.spectral_type} star.", spectral_type=system.spectral_type)
        # Before the civilization check, deliberately: "already has a civilization" is a fact
        # about the system, and answering it for an unstudied one would hand the player free
        # reconnaissance. 20 % is the same threshold `describe_civilization` reveals it at.
        if system.knowledge < GENESIS_KNOWLEDGE_REQUIRED:
            return False, text("message.genesis.study_first",
                               "Study the system first: 20% knowledge is needed before launching an ark.", percent=GENESIS_KNOWLEDGE_REQUIRED)
        if system.has_civilization:
            return False, text("message.genesis.inhabited", "Cannot seed a system that already has a civilization.")
        if system.name in self.seeded_worlds or getattr(system, "is_seeded", False):
            return False, text("message.genesis.already_seeded", "System is already seeded.")
        if game.research_points < self.seed_cost_rp:
            return False, text("message.genesis.needs_rp",
                               f"Insufficient Research Points ({self.seed_cost_rp} required).", n=self.seed_cost_rp)
        if game.funding < self.seed_cost_funding:
            return False, text("message.genesis.needs_funding",
                               f"Insufficient Funding ({self.seed_cost_funding}% required).", percent=self.seed_cost_funding)
        if game.action_points < self.seed_cost_ap:
            return False, text("message.genesis.needs_ap",
                               f"Not enough Action Points ({self.seed_cost_ap} required).", n=self.seed_cost_ap)

        game.research_points -= self.seed_cost_rp
        game.funding -= self.seed_cost_funding
        game.action_points -= self.seed_cost_ap

        arrival_gen = ark_arrival_generation(game.generation, system.distance)
        world = SeededWorld(system.name, game.generation, arrival_gen)
        self.seeded_worlds[system.name] = world
        system.is_seeded = True
        self.seeds_this_gen += 1
        note = getattr(game, "note_player_action", None)
        if callable(note):  # anti-stagnation bookkeeping and the generation log on the program
            note("genesis_seed",
                 text("log.genesis_seed", f"Launched a Genesis ark toward {system.name}", system=system.name),
                 text("cost.ap_and_rp", f"{self.seed_cost_ap} AP + {self.seed_cost_rp} RP",
                      ap=self.seed_cost_ap, rp=self.seed_cost_rp))
        stats = getattr(game, "stats", None)
        if stats is not None:
            stats["worlds_seeded"] = stats.get("worlds_seeded", 0) + 1

        news_takes = news_generations(system.distance)
        logging.info(f"GENESIS: Ark launched toward {system.name} (Gen {game.generation}, "
                     f"arrival Gen {arrival_gen})")
        return True, text(
            "message.genesis.launched",
            f"🚀 Genesis ark launched toward {system.name} ({system.distance:.1f} LY). "
            f"At 0.05c it lands in Generation {arrival_gen}; the colony is self-sustaining "
            f"~{SELF_SUSTAINING_AGE} generations after that, industrial at ~{INDUSTRIAL_AGE}, "
            f"spacefaring at ~{SPACEFLIGHT_AGE} (Generation {arrival_gen + SPACEFLIGHT_AGE}). "
            f"News of each step takes {news_takes} generation(s) to reach us. "
            "What they think of their makers is up to them.",
            system=system.name, distance=float(f"{system.distance:.1f}"), speed=ARK_SPEED_C,
            generation=arrival_gen, self_sustaining=SELF_SUSTAINING_AGE, industrial=INDUSTRIAL_AGE,
            spaceflight=SPACEFLIGHT_AGE, spaceflight_generation=arrival_gen + SPACEFLIGHT_AGE,
            news_takes=news_takes)

    # ------------------------------------------------------------------ per generation
    def advance_generation(self, game) -> None:
        """Update seeded worlds"""
        self.seeds_this_gen = 0
        self.deliver_news(game)
        for world in list(self.seeded_worlds.values()):
            if world.is_destroyed or (world.resolved and world.pending_greeting is None):
                continue
            system = game.star_systems.get(world.system_name)
            self._report_growth(world, game, 0 if system is None else news_generations(system.distance))
            if not world.resolved and world.get_age_since_arrival(game.generation) >= SPACEFLIGHT_AGE:
                logging.info(f"GENESIS: {world.system_name} achieved Spaceflight")
                self._resolve(world, game)

    @staticmethod
    def _report_growth(world: SeededWorld, game, news_takes: int) -> None:
        """The next step of a colony, once its light is here: at most one step a generation."""
        age = world.get_age_since_arrival(game.generation) - news_takes
        if world.evolution_stage == 0 and age >= 0:  # the ark has landed
            world.evolution_stage = 1
            logging.info(f"GENESIS: news of the landing on {world.system_name}; colony founded")
            game.emit("genesis", textkeys.text("event.genesis.landed",
                                                 f"🚀 GENESIS UPDATE: The ark has reached {world.system_name}. "
                                                 "The guardians report a landing, a shelter and the first thawed embryos.",
                                                 system=world.system_name),
                      system=world.system_name, stage=world.stage_name)
        elif world.evolution_stage == 1 and age >= SELF_SUSTAINING_AGE:
            world.evolution_stage = 2
            logging.info(f"GENESIS: news that {world.system_name} is self-sustaining")
            game.emit("genesis", textkeys.text("event.genesis.self_sustaining",
                                                 f"🌱 GENESIS UPDATE: The colony on {world.system_name} feeds itself. "
                                                 "The archive is no longer the only thing keeping them alive.",
                                                 system=world.system_name),
                      system=world.system_name, stage=world.stage_name)
        elif world.evolution_stage == 2 and age >= INDUSTRIAL_AGE:
            world.evolution_stage = 3
            logging.info(f"GENESIS: news that {world.system_name} reached Industrial stage")
            game.emit("genesis", textkeys.text("event.genesis.industrial",
                                                 f"🏭 GENESIS UPDATE: {world.system_name} has an industrial civilization. "
                                                 "Their first radio signals are our own genome, sung back to us.",
                                                 system=world.system_name),
                      system=world.system_name, stage=world.stage_name)

    def deliver_news(self, game, system_name: Optional[str] = None) -> None:
        """What grown colonies (or the one named) had to say, heard once its light is here."""
        for world in list(self.seeded_worlds.values()):
            if system_name is not None and world.system_name != system_name:
                continue
            if (world.pending_greeting is not None and world.greeting_arrival_gen is not None
                    and game.generation >= world.greeting_arrival_gen):
                self._deliver(world, game)

    def _resolve(self, world: SeededWorld, game) -> None:
        """A spacefaring creation decides what its makers are to it.

        Earth learns of it one light-time later, whichever way it went: until then nothing the
        player can see depends on the choice, or shows that it was made.
        """
        world.resolved = True
        system = game.star_systems.get(world.system_name)
        if system is None:
            return

        hostile = random.random() < 0.5
        world.is_hostile = hostile
        world.outcome = "hostile" if hostile else "ally"
        ctx = {"system": system.name, "year": game.start_year + (game.generation - 1) * 25}
        heard_gen = game.generation + news_generations(system.distance)

        if hostile:
            world.pending_greeting = game.content.special("genesis_hostile", ctx)
            game._launch_fleet(system, game.generation + fleet_travel_generations(system.distance), heard_gen,
                               "genesis_fleet", note=" Our own creation has turned against us.",
                               source_stage="INTERPLANETARY", launch_year=ctx["year"])
        else:
            world.pending_greeting = game.content.genesis_greeting(ctx)
        world.greeting_arrival_gen = heard_gen
        logging.info(f"GENESIS: word from {system.name} in flight ({world.outcome}), arrival Gen {heard_gen}")

    @staticmethod
    def _become_a_civilization(world: SeededWorld, system, game, decided_gen: int) -> None:
        """From now on the sky has one more civilization in it, with the history it has had."""
        from .legacy_of_stars_v3 import CivilizationStage  # local import avoids a circular dependency

        system.has_civilization = True
        system.is_extinct = False
        system.has_swan_song = False
        system.civilization_age = max(1, decided_gen - world.arrival_gen) * 25
        system.civilization_stage = CivilizationStage.INTERPLANETARY
        system.civilization_type = "hybrid_integrated"
        system.deception_level = 0.0
        system.knowledge = max(system.knowledge, 60)
        system.true_strategy, system.civilization_attitude = ("LA", 0.1) if world.is_hostile else ("LB", 0.9)
        # A colony we planted has a known history, from the year it was founded to the year it
        # made up its mind, so every reader can go through `state_at()` (T1) whether the
        # civilization was rolled or written by hand.
        decided = game.start_year + (decided_gen - 1) * 25
        system.set_deciding_timeline(int(decided - system.civilization_age), decided,
                                     decided + math.ceil(system.distance))

    def _deliver(self, world: SeededWorld, game) -> None:
        """Word from a grown colony reaches Earth: the alliance, or the danger, begins when we hear it."""
        greeting, heard_gen = world.pending_greeting, world.greeting_arrival_gen
        world.evolution_stage = len(STAGE_NAMES) - 1
        world.pending_greeting = None
        world.greeting_arrival_gen = None
        system = game.star_systems.get(world.system_name)
        if system is None:
            return
        self._become_a_civilization(world, system, game, heard_gen - news_generations(system.distance))

        if world.is_hostile:
            game.emit("genesis", textkeys.text("event.genesis.hostile", f"⚠️ GENESIS CRISIS: {greeting}", news=greeting),
                      system=system.name, outcome="hostile")
            game.add_fermi_evidence("dark_forest_evidence", 2,
                                    textkeys.text("fermi.reason.creation_hostile",
                                                  f"our creation on {system.name} turned hostile", system=system.name))
            return

        system.received_messages.append(greeting)
        game.public_support = min(100, game.public_support + 20)
        game.knowledge_base = min(100, game.knowledge_base + 10)
        game.emit("genesis",
                  textkeys.text("event.genesis.ally",
                                f"🤝 GENESIS SUCCESS: {system.name} greets us as Parents of the Stars.\n\"{greeting}\"\n\n"
                                "A permanent alliance is formed. Public support +20%, knowledge +10%.",
                                system=system.name, greeting=greeting, support=20, knowledge=10),
                  system=system.name, outcome="ally")
        game.add_fermi_evidence("cooperation_evidence", 2,
                                textkeys.text("fermi.reason.creation_ally",
                                              f"our creation on {system.name} became an ally", system=system.name))
        game.unlock_achievement("Parents of the Stars")

    # ------------------------------------------------------------------ display / persistence
    def get_summary(self) -> str:
        """Get summary string for UI"""
        if not self.unlocked:
            return textkeys.text("genesis.summary.locked", "Genesis Project: Locked")
        if not self.seeded_worlds:
            return textkeys.text("genesis.summary.no_worlds", "Genesis Project: Active (0 worlds seeded)")
        count = len(self.seeded_worlds)
        lines = [textkeys.text("genesis.summary.worlds", f"Genesis Project: {count} world(s) seeded", count=count)]
        for name, world in self.seeded_worlds.items():
            if world.resolved and world.pending_greeting is None:
                status = "HOSTILE" if world.is_hostile else "Allied"
            else:
                status = "Developing"
            lines.append(textkeys.text("genesis.summary.world", f"  - {name}: {world.stage_name} ({status})",
                                       system=name, stage=world.evolution_stage, status=status.lower()))
        return textkeys.join(lines, "\n")

    def to_dict(self) -> Dict:
        return {
            "unlocked": self.unlocked,
            "seeds_this_gen": self.seeds_this_gen,
            "worlds": [world.to_dict() for world in self.seeded_worlds.values()],
        }

    @classmethod
    def from_dict(cls, data: Dict) -> "GenesisProject":
        project = cls()
        project.unlocked = data.get("unlocked", False)
        project.seeds_this_gen = data.get("seeds_this_gen", 0)
        for entry in data.get("worlds", []):
            world = SeededWorld.from_dict(entry)
            project.seeded_worlds[world.system_name] = world
        return project
