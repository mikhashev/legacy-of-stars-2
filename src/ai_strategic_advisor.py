"""
AI Strategic Advisor for Legacy of Stars.

Provides context-aware strategic recommendations.  With an LLM available the
briefing is generated; otherwise (the default) a rule-based analyst produces it
from the same game state.  Both paths read only what the player can see.
"""

import logging
from typing import List

from . import textkeys


class AIStrategicAdvisor:
    """Analyzes game state and provides strategic recommendations"""

    SYSTEM_PROMPT = """You are Earth's Strategic AI Advisor for SETI operations in a Dark Forest universe.

Your role:
- Analyze threats and opportunities
- Identify suspicious patterns
- Recommend specific actions
- Forecast long-term consequences

Remember:
- Dark Forest theory: Silence may indicate hostility (LA strategy)
- Not all civilizations are friendly (LA/LBA exist)
- Light-speed delays mean attacks take generations to arrive
- Resource management is critical (AP, support, funding)

Be concise, actionable, and strategic. Format your response with clear sections."""

    # A briefing is read, not scrolled: a program that has been shouting for two centuries can
    # have a hundred overdue messages, and listing them all would bury everything above.
    MAX_OVERDUE_LINES = 6

    def __init__(self, ai_manager=None):
        self.ai_manager = ai_manager

    # ------------------------------------------------------------------ entry point
    def analyze_game_state(self, program) -> str:
        """Analyze the current situation and provide recommendations."""
        if self.ai_manager is not None and self.ai_manager.is_available():
            context = self._build_context(program)
            analysis_prompt = f"""Analyze the current game state and provide strategic recommendations:

{context}

Provide:
1. THREAT ASSESSMENT (current danger level)
2. SUSPICIOUS PATTERNS (systems to avoid/watch)
3. RECOMMENDED ACTIONS (what to do this generation)
4. LONG-TERM STRATEGY (next 3-5 generations)
5. FORECAST (predicted outcomes)

Keep each section brief (2-3 sentences max). Be direct and actionable."""
            try:
                advice = self.ai_manager.generate_text(analysis_prompt, self.SYSTEM_PROMPT)
            except Exception as exc:  # noqa: BLE001 - advisor must always answer
                logging.error(f"AI Advisor error: {exc}")
                advice = None
            if advice:
                return self._format_advice(advice, program)
        return self._rule_based_briefing(program)

    # ------------------------------------------------------------------ context
    @staticmethod
    def _contacted(program) -> List[str]:
        return [name for name, s in program.star_systems.items()
                if s.has_civilization and not s.is_extinct and len(s.received_messages) > 0]

    def _build_context(self, program) -> str:
        """Build the game-state context for the LLM (player-visible information only)."""
        parts = []
        current_year = program.start_year + ((program.generation - 1) * 25)
        parts.append("CURRENT STATE:")
        parts.append(f"Generation {program.generation} (Year {current_year})")
        parts.append(f"Action Points: {program.action_points}/{program.max_action_points}")
        parts.append(f"Public Support: {int(program.public_support)}%")
        parts.append(f"Funding: {int(program.funding)}%")
        parts.append(f"Knowledge Base: {int(program.knowledge_base)}%")
        parts.append(f"Research Points: {int(program.research_points)}")
        parts.append(f"Tech Level: {program.tech_level}")
        parts.append("")

        if program.pending_attack_warnings:
            parts.append(f"ACTIVE THREATS: {len(program.pending_attack_warnings)}")
            for warning in program.pending_attack_warnings:
                etas = warning.get_etas_remaining(program.generation)
                parts.append(f"  - {warning.source.name}: {etas} gens away, {warning.get_defense_percentage()}% defended")
        else:
            parts.append("ACTIVE THREATS: None")
        parts.append("")

        contacted = self._contacted(program)
        silent = [(n, len(s.messages_sent)) for n, s in program.star_systems.items()
                  if s.has_civilization and not s.is_extinct and s.messages_sent and not s.received_messages]
        extinct = [n for n, s in program.star_systems.items() if s.has_civilization and s.is_extinct and s.knowledge >= 20]
        parts.append("KNOWN CIVILIZATIONS:")
        parts.append(f"  Contacted (responded): {len(contacted)} {', '.join(contacted)}")
        if silent:
            parts.append(f"  Silent (messaged, no response): {len(silent)}")
            for name, count in silent[:3]:
                parts.append(f"    {name} ({count} messages sent, 0 received)")
        if extinct:
            parts.append(f"  Extinct: {', '.join(extinct[:3])}")
        parts.append("")
        parts.append("EXISTENTIAL RISKS:")
        parts.append(f"  Self-Destruct: {program.self_destruct_risk * 100:.1f}%")
        parts.append(f"  Ecological: {program.ecological_risk * 100:.1f}%")
        parts.append(f"  Integration: {program.integration.integration_level:.0%}")
        parts.append("")
        if program.public_support < 30:
            parts.append("WARNING: Public support critically low!")
        if program.funding < 30:
            parts.append("WARNING: Funding critically low!")
        total_evidence = sum(program.fermi_evidence.values())
        from .legacy_of_stars_v3 import CONTACT_VICTORY_GOAL  # local: avoids a circular import
        parts.append(f"\nVICTORY PROGRESS: {len(contacted)}/{CONTACT_VICTORY_GOAL} contacts, "
                     f"{total_evidence}/15 Fermi evidence")
        return "\n".join(parts)

    def _format_advice(self, raw_advice: str, program) -> str:
        header = f"\n{'=' * 60}\n🤖 AI STRATEGIC BRIEFING - Generation {program.generation}\n{'=' * 60}\n"
        footer = f"\n{'=' * 60}\nEnd of briefing. Use this analysis to guide your decisions.\n{'=' * 60}\n"
        return header + raw_advice + footer

    # ------------------------------------------------------------------ rule-based analyst
    def _rule_based_briefing(self, program) -> str:
        """Deterministic analysis of the visible game state."""
        gen = program.generation
        threats = program.pending_attack_warnings
        support = program.public_support
        funding = program.funding
        contacted = self._contacted(program)
        # Every line keeps its text reference (DEMO_PLAN 5.7); the rulers and the blank lines
        # between sections are layout and travel as written.
        text = textkeys.text
        lines = [f"\n{'=' * 60}",
                 text("brief.title", f"🤖 AI STRATEGIC BRIEFING - Generation {gen}", generation=gen),
                 f"{'=' * 60}", ""]

        # Threats
        lines.append(text("brief.threats.heading", "THREAT ASSESSMENT:"))
        if threats:
            for warning in threats:
                etas = warning.get_etas_remaining(gen)
                defended = warning.get_defense_percentage()
                urgency = "IMMINENT" if etas <= 1 else ("HIGH" if etas <= 3 else "TRACKED")
                lines.append(text("brief.threats.fleet",
                                  f"  ⚠️ {urgency}: {warning.type_label} from {warning.source.name} - "
                                  f"ETA {etas} gen(s), {defended}% defended",
                                  urgency=urgency, attack_type=warning.attack_type, system=warning.source.name,
                                  eta=etas, defended=defended))
            if any(w.get_defense_percentage() == 0 for w in threats):
                lines.append(text("brief.threats.deploy",
                                  "  → Deploy Evacuation or the Emergency Defense Protocol before arrival."))
        else:
            front = program.leakage_system.leakage_front(
                program.start_year + (program.generation - 1) * 25)
            lines.append(text("brief.threats.none",
                              "  ✓ No hostile fleets detected. Our leakage front has already passed "
                              f"{front:.0f} LY.", front=float(f"{front:.0f}")))
        lines.append("")

        # Resources
        lines.append(text("brief.resources.heading", "RESOURCE STATUS:"))
        if support < 30:
            lines.append(text("brief.resources.support_critical",
                              "  ❌ CRITICAL: Public support dangerously low. Conduct outreach NOW."))
        elif support < 50:
            lines.append(text("brief.resources.support_declining",
                              "  ⚠️ Public support declining. Schedule an outreach campaign."))
        else:
            lines.append(text("brief.resources.support_adequate", "  ✓ Public support adequate."))
        if funding < 30:
            lines.append(text("brief.resources.funding_critical",
                              "  ❌ CRITICAL: Funding crisis. Support drives funding; restore it first."))
        elif funding < 50:
            lines.append(text("brief.resources.funding_low", "  ⚠️ Funding below optimal."))
        else:
            lines.append(text("brief.resources.funding_stable", "  ✓ Funding stable."))
        affordable = [t for t in program.available_technologies() if program.research_points >= t.cost]
        if affordable:
            names = ", ".join(t.name for t in affordable[:3])
            lines.append(text("brief.resources.research", f"  💡 Research available now: {names}",
                              techs=[t.id for t in affordable[:3]]))
        lines.append("")

        # Systems
        lines.append(text("brief.systems.heading", "SYSTEM NOTES:"))
        noted = 0
        for name, system in program.star_systems.items():
            if system.messages_sent or system.knowledge > 0:
                note = self.get_system_risk_assessment(program, name)
                lines.append(text("brief.item", f"  - {note}", text=note))
                noted += 1
            if noted >= 6:
                break
        if not noted:
            lines.append(text("brief.systems.none_studied",
                              "  - No systems studied yet. Focus Research reveals who is out there."))
        in_reach = program.undiscovered_within_reach()   # prunes stale names, so count it first
        beyond_reach = len(program.undiscovered) - in_reach
        if beyond_reach > 0:
            # Said once, not per star: the deep sky is a technology problem, and the answers it
            # holds come back to the director's descendants, not to the one who sends.
            reach = f"{program.detection_reach_ly():.0f}"
            lines.append(text("brief.systems.reach",
                              f"  - Detection reach {reach} LY; {beyond_reach} "
                              "catalogued stars lie beyond it - Detection technologies extend it.",
                              reach=float(reach), beyond=beyond_reach))
        overdue = self._unanswered_message_lines(program)
        for line in overdue[:self.MAX_OVERDUE_LINES]:
            lines.append(text("brief.item", f"  - {line}", text=line))
        if len(overdue) > self.MAX_OVERDUE_LINES:
            lines.append(text("brief.systems.overdue_more",
                              f"  - ...and {len(overdue) - self.MAX_OVERDUE_LINES} further message(s) "
                              "whose answer is overdue.", count=len(overdue) - self.MAX_OVERDUE_LINES))
        lines.append("")

        # Integration
        level = program.integration.integration_level
        percent = int(f"{level:.0%}"[:-1])
        if gen <= 30:
            lines.append(text("brief.integration.grace",
                              f"INTEGRATION: {level:.0%} - grace period until Generation 30, "
                              "then low integration will cost support and raise self-destruct risk.",
                              percent=percent, generation=30))
        elif level < 0.3:
            lines.append(text("brief.integration.crisis",
                              f"INTEGRATION: {level:.0%} - CRISIS. Research Transcendence technologies "
                              "(Bio-Engineering → Synthetic Biology / Neural Interface).", percent=percent))
        else:
            lines.append(text("brief.integration.transition",
                              f"INTEGRATION: {level:.0%} - transition under way.", percent=percent))
        lines.append("")

        # Recommendations
        lines.append(text("brief.actions.heading", "RECOMMENDED ACTIONS:"))
        recs = []
        if threats and any(w.get_defense_percentage() < 50 for w in threats):
            recs.append(text("brief.actions.defend", "Defend against incoming fleets (Defensive Actions)."))
        if support < 50:
            recs.append(text("brief.actions.outreach", "Public Outreach to restore support."))
        if program.swan_song_targets():
            # The threshold is the engine's, not a round number: a scan needs
            # SWAN_SONG_KNOWLEDGE_REQUIRED % knowledge, and the briefing must not name a higher one.
            from .legacy_of_stars_v3 import SWAN_SONG_KNOWLEDGE_REQUIRED  # local: avoids a circular import
            recs.append(text("brief.actions.swan_songs",
                             f"Study extinct systems to {SWAN_SONG_KNOWLEDGE_REQUIRED}%+ knowledge, "
                             "then listen for their swan songs.", percent=SWAN_SONG_KNOWLEDGE_REQUIRED))
        unknown = [n for n, s in program.star_systems.items() if s.knowledge < 20]
        if unknown:
            recs.append(text("brief.actions.study", f"Focus Research on unstudied systems ({unknown[0]} first).",
                             system=unknown[0]))
        from .legacy_of_stars_v3 import CONTACT_VICTORY_GOAL  # local: avoids a circular import
        if len(contacted) < CONTACT_VICTORY_GOAL:
            recs.append(text("brief.actions.write_to_friends",
                             "Message civilizations that already responded; each reply is safe evidence of cooperation."))
        if not recs:
            recs.append(text("brief.actions.stable",
                             "Position is stable. Invest research points in detection and defense technologies."))
        for i, rec in enumerate(recs, 1):
            lines.append(text("brief.numbered", f"  {i}. {rec}", n=i, text=rec))
        lines.append("")

        total_evidence = sum(program.fermi_evidence.values())
        lines.append(text("brief.progress",
                          f"VICTORY PROGRESS: {len(contacted)}/{CONTACT_VICTORY_GOAL} contacts | "
                          f"Fermi evidence {total_evidence}/15",
                          contacts=len(contacted), contacts_goal=CONTACT_VICTORY_GOAL,
                          evidence=total_evidence, evidence_goal=15))
        lines.append(f"{'=' * 60}")
        lines.append(text("brief.complete", "AI Advisor analysis complete."))
        lines.append(f"{'=' * 60}")
        return textkeys.join(lines, "\n")

    @staticmethod
    def _unanswered_message_lines(program) -> List[str]:
        """One line per message whose answer is overdue - and no guess about why.

        A message is overdue when the year a reply would have arrived (`send + 2d`) has passed
        and none came. The advisor knows exactly as much as the player does at that point: the
        civilization may have chosen silence, or may have been gone before our signal landed,
        and only an observation - `d` years behind, always - can ever say which. Naming both
        possibilities is the honest briefing; naming one would be reading the engine's mind.
        """
        year_now = program.start_year + (program.generation - 1) * 25
        lines: List[str] = []
        for name, system in program.star_systems.items():
            for entry in getattr(system, "messages_sent", []):
                if not isinstance(entry, dict):
                    continue
                if entry.get("fate") in ("replied", "nobody"):
                    continue
                expected = entry.get("expected_reply_year")
                if expected is None or year_now < int(expected):
                    continue
                send_year = program.start_year + (int(entry.get("generation", 1)) - 1) * 25
                receipt_year = send_year + int(round(system.distance))
                line = textkeys.text(
                    "brief.overdue",
                    f"Our message to {name} reached its target in {receipt_year}; silence may mean "
                    "they chose not to answer, or that they are no longer there.",
                    system=name, year=receipt_year)
                if line not in lines:
                    lines.append(line)
        return lines

    def get_system_risk_assessment(self, program, system_name: str) -> str:
        """Assess the risk of a specific star system from visible evidence only.

        "Visible" is literal: the extinction fields it reads are the observed frame the engine
        refreshes every generation, so the advisor can only ever call a civilization dead once
        the light of its death has reached Earth.
        """
        text = textkeys.text
        if system_name not in program.star_systems:
            return text("brief.system.not_found", "System not found.")
        system = program.star_systems[system_name]

        if system.knowledge >= 20 and not system.has_civilization:
            return text("brief.system.nobody",
                        f"{system_name}: No civilization detected. Low risk; candidate for the Genesis Project.",
                        system=system_name)
        if system.knowledge >= 20 and system.is_extinct:
            hint = " Archives likely - listen for a swan song." if system.has_swan_song and system.knowledge >= 60 else ""
            english = f"{system_name}: Extinct civilization. No threat.{hint}"
            if hint:
                return text("brief.system.extinct_archives", english, system=system_name)
            return text("brief.system.extinct", english, system=system_name)

        sent = len(system.messages_sent)
        received = len(system.received_messages)
        if received > 0:
            return text("brief.system.responded",
                        f"{system_name}: Responded to {received} message(s). Contact established; verify intentions before sharing more.",
                        system=system_name, count=received)
        if sent > 0:
            return text("brief.system.unanswered",
                        f"{system_name}: ⚠️ SUSPICIOUS - {sent} message(s) sent, none answered. "
                        "Silence may mean a listener-only civilization... or a hostile one. Avoid further contact.",
                        system=system_name, count=sent)
        if system.knowledge >= 20:
            return text("brief.system.detected",
                        f"{system_name}: Civilization detected, not yet contacted. Study before speaking.",
                        system=system_name)
        return text("brief.system.unknown",
                    f"{system_name}: Unknown. Knowledge {int(system.knowledge)}%. Risk level unclear.",
                    system=system_name, knowledge=int(system.knowledge))
