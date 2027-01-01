/**
 * The event bus: how the scene and the audio layer hear what the engine did without ever
 * importing the store or the interface (DEMO_PLAN 5.2).
 *
 * The store is the only publisher. For every `perform()` the engine applied it publishes,
 * after its own state has been updated and in this order: one `action`, then one `event`
 * per engine event in the order the engine emitted them. A refused action publishes nothing.
 * `game` is published when a session starts or is replaced, so a subscriber can drop
 * whatever it was playing for the old one.
 *
 * Nothing here is a rule: subscribers present what happened, they never decide anything.
 */
import type { ActionId, GameEvent, ViewState } from "./types";

/** An action the engine applied (`PerformResult.ok` was true). */
export interface AppliedAction {
  id: ActionId;
  /** The parameters it was sent with. */
  params: Readonly<Record<string, unknown>>;
  /** The generation the game is in after the action. */
  generation: number;
}

/** A session began: a new game, a loaded save or fixture, or a return to the title. */
export interface GameChange {
  reason: "new" | "load" | "end";
  /** `null` for `"end"`. */
  view: ViewState | null;
}

export interface BusMessages {
  action: AppliedAction;
  event: GameEvent;
  game: GameChange;
}

export type BusTopic = keyof BusMessages;

type Listener<T extends BusTopic> = (message: BusMessages[T]) => void;

const listeners: { [T in BusTopic]: Set<Listener<T>> } = {
  action: new Set(),
  event: new Set(),
  game: new Set(),
};

/** Subscribe to one topic; the returned function unsubscribes. */
export function subscribe<T extends BusTopic>(topic: T, listener: Listener<T>): () => void {
  const set = listeners[topic] as Set<Listener<T>>;
  set.add(listener);
  return () => {
    set.delete(listener);
  };
}

export function publish<T extends BusTopic>(topic: T, message: BusMessages[T]): void {
  // A copy, so a listener that unsubscribes while it is being called skips nobody.
  for (const listener of [...(listeners[topic] as Set<Listener<T>>)]) {
    try {
      listener(message);
    } catch (error) {
      // A subscriber is presentation; its failure must not undo the action that was applied.
      console.error(`bus: a "${topic}" listener failed`, error);
    }
  }
}
