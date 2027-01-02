/**
 * The worker of the TypeScript core: the same messages as `worker.ts`, with no Python behind
 * them. Which of the two a page starts is decided in `debug.ts` (`core=`) and `bridge.ts`.
 */
import { PyRandom } from "./core/random";
import { Refusal, Session } from "./core/session";
import { english, ref } from "./core/textkeys";
import { GAME_DATA } from "./gameData";
import type { ReadyMessage, WorkerRequest, WorkerResponse } from "./types";

/** 32 bits, as many as Python gives a game begun without a seed. */
const entropy = (): number => crypto.getRandomValues(new Uint32Array(1))[0]!;

const session = new Session(GAME_DATA, new PyRandom(entropy()), { entropy, now: () => new Date() });

/** Strings in, JSON text out, as `los_call` of `worker.ts`. */
function call({ method, args: [a = "", b = "", c = ""] }: WorkerRequest): string {
  switch (method) {
    case "new_game":
      return session.newGame({ seed: a ? Number(a) : null, scenario: b || null, world: c || null });
    case "load":
      try {
        return session.load(a);
      } catch (error) {
        if (!(error instanceof Refusal)) throw error;
        return JSON.stringify({ refused: ref(error.words), message: english(error.words) });
      }
    case "save":
      return session.save();
    case "state":
      return session.state();
    case "perform":
      return session.perform(a, b || "{}");
  }
}

self.onmessage = ({ data }: MessageEvent<WorkerRequest | { type: "init" }>) => {
  if ("type" in data) {
    // Since the worker began, its own script included.
    const ready: ReadyMessage = { type: "ready", core: "ts", startupMs: Math.ceil(performance.now()) };
    self.postMessage(ready);
    return;
  }
  let answer: WorkerResponse;
  try {
    answer = { id: data.id, result: call(data) };
  } catch (error) {
    answer = { id: data.id, error: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(answer);
};
