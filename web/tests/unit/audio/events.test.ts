/**
 * Which engine happening is which cue (DEMO_PLAN 8.6), and that the layer hears the bus by
 * itself: publishing is all the store ever does for sound.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cueForAction, cueForEvent } from "../../../src/audio/events";
import { setAudio } from "../../../src/audio/index";
import { publish } from "../../../src/bus";
import type { ActionId, GameEvent } from "../../../src/types";

const action = (id: ActionId) => ({ id, params: {}, generation: 3 });
const event = (kind: string, data: Record<string, unknown> = {}) => ({ kind, text: "", data, generation: 3 }) as unknown as GameEvent;

describe("the cue for what the engine did", () => {
  it("a sent message is `transmit` and a handover is `handover`; no other action has a cue", () => {
    expect(cueForAction(action("send_message"))).toBe("transmit");
    expect(cueForAction(action("advance_generation"))).toBe("handover");
    for (const id of ["focus_research", "public_outreach", "research_tech", "defend", "undo", "demo_replay", "wow_reply"] as const) {
      expect(cueForAction(action(id)), id).toBeNull();
    }
  });

  it("a reply is `arrival`, the first one from a star is `contact`", () => {
    expect(cueForEvent(event("response_received", { system: "Tau Ceti", text: "", first: false }))).toBe("arrival");
    expect(cueForEvent(event("response_received", { system: "Tau Ceti", text: "", first: true }))).toBe("contact");
  });

  it("the light of a launch is `launch_light` and a fleet's arrival is `strike`", () => {
    expect(cueForEvent(event("attack_warning"))).toBe("launch_light");
    expect(cueForEvent(event("attack_resolved"))).toBe("strike");
  });

  it("every other event is silent", () => {
    for (const kind of ["generation_start", "crisis", "bonus", "system_discovered", "info_attack", "sky_change", "briefing", "achievement", "wow", "game_over"]) {
      expect(cueForEvent(event(kind)), kind).toBeNull();
    }
  });
});

describe("the layer on the bus", () => {
  afterEach(() => setAudio(null));

  it("plays the cues of one handover in the order the store published them", () => {
    const heard: string[] = [];
    setAudio({ cue: (name) => heard.push(name), setVolume() {}, suspend() {}, resume() {} });
    publish("action", action("advance_generation"));
    publish("event", event("generation_start", { year: 2002 }));
    publish("event", event("response_received", { system: "Tau Ceti", text: "", first: true }));
    publish("event", event("attack_warning"));
    publish("event", event("attack_resolved"));
    publish("action", action("send_message"));
    publish("action", action("focus_research"));
    expect(heard).toEqual(["handover", "contact", "launch_light", "strike", "transmit"]);
  });
});
