/**
 * How far biology and technology have grown together: `src/integration_progress.py`. Until they do,
 * what we can do outruns what we are, and after a grace of thirty generations that costs us.
 */
import { fixed, int, percent } from "./python";
import { Saved, isObject } from "./saved";
import { text, type Text, type Words } from "./textkeys";

export interface Integration {
  /** From 0 to 1. */
  level: number;
  /** What brought it there. */
  events: Record<string, unknown>[];
}
export const noIntegration = (): Integration => ({ level: 0, events: [] });

export const GRACE_GENERATIONS = 30;
const CRISIS_BELOW = 0.3;
const INTEGRATED_FROM = 0.7;
const TIER_5_FROM = 0.4;

type Standing = "grace" | "crisis" | "transition" | "integrated";

function standing({ level }: Integration, generation: number): Standing {
  if (level < CRISIS_BELOW) return generation <= GRACE_GENERATIONS ? "grace" : "crisis";
  return level < INTEGRATED_FROM ? "transition" : "integrated";
}
export const inCrisis = (integration: Integration, generation: number): boolean => standing(integration, generation) === "crisis";
export const isIntegrated = ({ level }: Integration): boolean => level >= INTEGRATED_FROM;

export function integrate(integration: Integration, amount: number, source: Words): void {
  integration.level = Math.max(0, Math.min(1, integration.level + amount));
  integration.events.push({ source: `${source}`, amount, new_level: integration.level });
}

/** What a generation multiplies the danger of destroying ourselves by. */
export function riskFactor(integration: Integration, generation: number): number {
  if (generation <= GRACE_GENERATIONS) return 1;
  if (inCrisis(integration, generation)) return 1.2;
  return isIntegrated(integration) ? 0.7 : 1;
}
/** Points of public support a generation takes. */
export const supportPenalty = (integration: Integration, generation: number): number => (inCrisis(integration, generation) ? -10 : 0);
export const researchEfficiency = (integration: Integration, generation: number): number => (inCrisis(integration, generation) ? 0.85 : 1);

/** The danger of destroying ourselves after one more generation. */
export function nextSelfDestructRisk({ level }: Integration, risk: number, generation: number): number {
  const early = generation <= GRACE_GENERATIONS;
  const growth = early ? 0.0005 : level < CRISIS_BELOW ? 0.0015 : level < INTEGRATED_FROM ? 0.0005 : -0.001;
  return Math.max(early ? 0 : 0.001, Math.min(0.08, risk + growth));
}

/** Why the last tier is closed, or null. */
export function tier5Lock({ level }: Integration): Text | null {
  if (level >= TIER_5_FROM) return null;
  const shown = percent(level, 0);
  return text("tech.locked.integration", `requires 40% integration progress (currently ${shown})`, { required: 40, current: int(Number(shown.slice(0, -1))) });
}

const STATUS: Record<Standing, Text> = {
  grace: text("status.integration.crisis_grace", "CRISIS (GRACE PERIOD)"),
  crisis: text("status.integration.crisis", "CRISIS"),
  transition: text("status.integration.transitioning", "TRANSITIONING"),
  integrated: text("status.integration.integrated", "INTEGRATED"),
};
export const integrationStatus = (integration: Integration, generation: number): Text => STATUS[standing(integration, generation)];

const DETAILS: Record<Standing, Text[]> = {
  grace: [text("message.integration.grace", "🛡️ GRACE PERIOD ACTIVE (Gen 1-30): Penalties suppressed.")],
  crisis: [
    text("message.integration.warning", "⚠️ WARNING: Low integration causing:"),
    text("message.integration.warning_risk", "  • +20% self-destruct risk"),
    text("message.integration.warning_support", "  • -10% public support per generation"),
    text("message.integration.warning_research", "  • -15% research efficiency"),
    text("message.integration.warning_tier5", "  • Cannot research Tier 5 technologies"),
  ],
  transition: [],
  integrated: [text("message.integration.benefits", "✨ High integration benefits:"), text("message.integration.benefits_risk", "  • -30% self-destruct risk")],
};

/** What a technology with an effect of its own says after it. */
export function integrationLines(integration: Integration, generation: number): Text[] {
  const level = fixed(integration.level * 100, 1);
  const status = integrationStatus(integration, generation);
  const progress = text("message.integration.progress", `🧬 Integration Progress: ${level}% (${status})`, { percent: Number(level), status });
  return [progress, ...DETAILS[standing(integration, generation)]];
}

export const writeIntegration = ({ level, events }: Integration): Record<string, unknown> => ({ integration_level: level, integration_events: events.map((event) => ({ ...event })) });

export function readIntegration(data: unknown, where = "integration"): Integration {
  const saved = new Saved(data, where);
  return {
    level: saved.float("integration_level", 0),
    events: saved.list("integration_events", (item) => {
      if (!isObject(item)) throw saved.damaged("integration_events");
      return { ...item };
    }),
  };
}
