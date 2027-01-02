"""
Attack Early Warning System for Legacy of Stars
Provides realistic light-speed based defense against hostile fleets
"""

import logging
from typing import Any, Dict, Optional

from .passive_leakage import FUSION_SPEED_C, LASER_SAIL_SPEED_C

# Player-facing names for the kinds of attack the engine can schedule.
ATTACK_TYPE_LABELS = {
    "fleet": "hostile fleet",
    "laser_sail_probe": "laser-sail probe swarm (0.175c)",
    "fusion_strike": "fusion strike fleet (0.12c)",
    "wow_fleet": "fleet from the WOW! signal source",
    "genesis_fleet": "fleet from a civilization we seeded",
    "mirror_fleet": "fleet from the mirror civilization",
}


# How fast each kind crosses, as a fraction of light speed: the same figures the launch rules
# use to set the arrival generation, so where a fleet "must be now" follows from its launch year.
FLEET_SPEED_C = 0.10
ATTACK_SPEED_C = {
    "fleet": FLEET_SPEED_C,
    "laser_sail_probe": LASER_SAIL_SPEED_C,
    "fusion_strike": FUSION_SPEED_C,
    "wow_fleet": FLEET_SPEED_C,
    "genesis_fleet": FLEET_SPEED_C,
    "mirror_fleet": FLEET_SPEED_C,
}


class AttackWarning:
    """Tracks an incoming hostile fleet attack"""

    def __init__(self, source_system, arrival_generation, current_generation, attack_type: str = "fleet",
                 source_stage_name: Optional[str] = None, launch_year: Optional[int] = None):
        self.source = source_system
        self.arrival_gen = arrival_generation
        self.detected_gen = current_generation
        self.attack_type = attack_type
        # The stage the source was in when it launched. A fleet is as strong as the civilization
        # that built it, and it crosses centuries: by the time it arrives its builders may be
        # further along, or gone. `None` means "read the source's current stage" (old saves).
        self.source_stage_name = source_stage_name
        # The year the fleet left its star, recorded when the launch was scheduled. `None` for a
        # warning from a save written before the year was kept: `ContactProgram.launch_year_of`
        # derives it then.
        self.launch_year = launch_year
        self.defensive_actions_taken = []
        self.defense_multiplier = 1.0  # 1.0 = no reduction, 0.5 = 50% reduction
        # An offer of peace on its way: {"answer_gen", "accepted", "director", "skill"}. Whether
        # they agree is settled when it is sent and stays hidden until `answer_gen`, when the
        # light of the fleet turning round would be here.
        self.peace_offer: Optional[Dict[str, Any]] = None

    @property
    def type_label(self) -> str:
        return ATTACK_TYPE_LABELS.get(self.attack_type, self.attack_type.replace("_", " "))

    @property
    def speed_c(self) -> float:
        """This fleet's speed as a fraction of light speed."""
        return ATTACK_SPEED_C.get(self.attack_type, FLEET_SPEED_C)

    def get_etas_remaining(self, current_gen):
        """Get generations until arrival"""
        return max(0, self.arrival_gen - current_gen)

    def get_defense_percentage(self):
        """Get damage reduction as percentage"""
        return int((1 - self.defense_multiplier) * 100)

    def apply_emergency_defense(self):
        """Emergency Defense Protocol - 50% reduction"""
        self.defense_multiplier *= 0.5
        self.defensive_actions_taken.append("Emergency Defense Protocol")

    def apply_evacuation(self):
        """Evacuate Critical Infrastructure - 30% reduction"""
        self.defense_multiplier *= 0.7
        self.defensive_actions_taken.append("Evacuation")

    def apply_diplomatic_attempt(self) -> str:
        """Record diplomatic contact attempt. Outcome unknown — no mechanical guarantee."""
        self.defensive_actions_taken.append("Diplomatic Contact")
        return "Diplomatic signal transmitted. No guaranteed effect — the fleet may ignore it."

    # ------------------------------------------------------------------ persistence
    def to_dict(self) -> Dict[str, Any]:
        return {
            "source": self.source.name,
            "arrival_gen": self.arrival_gen,
            "detected_gen": self.detected_gen,
            "attack_type": self.attack_type,
            "source_stage_name": self.source_stage_name,
            "launch_year": self.launch_year,
            "defensive_actions_taken": list(self.defensive_actions_taken),
            "defense_multiplier": self.defense_multiplier,
            "peace_offer": None if self.peace_offer is None else dict(self.peace_offer),
        }

    @classmethod
    def from_dict(cls, data: Dict[str, Any], systems: Dict[str, Any]) -> Optional["AttackWarning"]:
        source = systems.get(data.get("source"))
        if source is None:
            logging.warning(f"Save refers to an unknown attack source {data.get('source')!r}; warning dropped")
            return None
        warning = cls(source, data["arrival_gen"], data.get("detected_gen", data["arrival_gen"]),
                      data.get("attack_type", "fleet"),
                      # A save written before T2 did not record it: fall back to the source's
                      # current stage, which is exactly what the engine used to do.
                      source_stage_name=data.get("source_stage_name"),
                      launch_year=data.get("launch_year"))
        warning.defensive_actions_taken = list(data.get("defensive_actions_taken", []))
        warning.defense_multiplier = data.get("defense_multiplier", 1.0)
        # A save written when offers were answered at once has none on its way.
        offer = data.get("peace_offer")
        warning.peace_offer = None if offer is None else {
            "answer_gen": int(offer["answer_gen"]), "accepted": bool(offer.get("accepted")),
            "director": offer["director"], "skill": int(offer["skill"])}
        return warning
