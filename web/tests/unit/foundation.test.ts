/**
 * The bus and the debug parameters (DEMO_PLAN 5.2, 5.4): the two seams every layer reads.
 */
import { describe, expect, it, vi } from "vitest";
import { publish, subscribe } from "../../src/bus";
import { parseDebugParams } from "../../src/debug";
import type { GameEvent } from "../../src/types";

const event = (kind: "crisis" | "bonus", generation: number): GameEvent => ({ kind, text: "", data: {}, generation });

describe("the bus", () => {
  it("delivers each message to every subscriber of its topic, in order", () => {
    const heard: string[] = [];
    const stopA = subscribe("event", (message) => heard.push(`a:${message.kind}:${message.generation}`));
    const stopB = subscribe("event", (message) => heard.push(`b:${message.kind}`));
    const stopAction = subscribe("action", (message) => heard.push(`action:${message.id}`));
    publish("action", { id: "advance_generation", params: {}, generation: 2 });
    publish("event", event("crisis", 2));
    publish("event", event("bonus", 2));
    stopA();
    publish("event", event("crisis", 3));
    stopB();
    stopAction();
    publish("event", event("crisis", 4));
    expect(heard).toEqual(["action:advance_generation", "a:crisis:2", "b:crisis", "a:bonus:2", "b:bonus", "b:crisis"]);
  });

  it("a listener that throws does not stop the others", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const heard: string[] = [];
    const stopBad = subscribe("game", () => {
      throw new Error("broken listener");
    });
    const stopGood = subscribe("game", (message) => heard.push(message.reason));
    publish("game", { reason: "end", view: null });
    stopBad();
    stopGood();
    expect(heard).toEqual(["end"]);
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });
});

describe("debug parameters", () => {
  it("nothing in the URL changes nothing", () => {
    expect(parseDebugParams("")).toEqual({
      seed: null, demo: false, gen: null, select: null, lang: null,
      mute: false, ui: true, reduce: false, debug: false, any: false, core: "python",
    });
  });

  it("reads every parameter of the contract", () => {
    const params = parseDebugParams("?demo=1&gen=9&select=Alpha%20Centauri&lang=ru&mute=1&ui=0&reduce=1&debug=1&seed=7");
    expect(params).toEqual({
      seed: 7, demo: true, gen: 9, select: "Alpha Centauri", lang: "ru",
      mute: true, ui: false, reduce: true, debug: true, any: true, core: "python",
    });
  });

  it.each(["seed=1", "demo=1", "gen=3", "select=Sol", "lang=xx", "mute=1", "ui=0", "reduce=1", "debug=1"])(
    "%s alone is enough to publish the hooks",
    (query) => {
      expect(parseDebugParams(`?${query}`).any).toBe(true);
    },
  );

  it("takes the engine by name, and publishes nothing for it", () => {
    expect(parseDebugParams("?core=ts")).toMatchObject({ core: "ts", any: false });
    expect(parseDebugParams("?core=rust").core).toBe("python");
  });

  it("ignores values it does not know", () => {
    const params = parseDebugParams("?seed=abc&lang=de&gen=1.5&ui=1&select=");
    expect(params.seed).toBeNull();
    expect(parseDebugParams("?seed=9007199254740993").seed).toBeNull();
    expect(params.lang).toBeNull();
    expect(params.gen).toBeNull();
    expect(params.select).toBeNull();
    expect(params.any).toBe(false);
  });
});
