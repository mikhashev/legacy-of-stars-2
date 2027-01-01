/**
 * Unit tests for `src/scene/palette.ts` (run with `npm run unit`): the mood a caption carries
 * is read off the sentence the engine printed, and off nothing else.
 */
import { describe, expect, it } from "vitest";
import { moodFor } from "../../../src/scene/palette";

describe("moodFor", () => {
  it("shows nothing for a system the telescopes have not studied", () => {
    expect(moodFor(0, "")).toBe("unknown");
    expect(moodFor(15, "")).toBe("unknown");
  });

  it("does not read a civilization into a sentence that denies one", () => {
    // Both of these mention the keywords while saying the system is empty.
    expect(moodFor(40, "No signs of civilization detected.")).toBe("quiet");
    expect(moodFor(10, "Faint signals detected. System appears lifeless.")).toBe("quiet");
  });

  it("marks the extinct ones grey, whichever wording the engine used", () => {
    expect(moodFor(40, "EXTINCT CIVILIZATION detected. Silent for ~4200 years (as seen from Earth).")).toBe(
      "extinct",
    );
    expect(
      moodFor(80, "EXTINCT: Civilization went silent 4200 years ago; automated transmissions continue. Data archives may exist."),
    ).toBe("extinct");
  });

  it("marks a living civilization at every knowledge level the engine describes one at", () => {
    expect(moodFor(10, "Possible artificial signals detected.")).toBe("inhabited");
    expect(moodFor(30, "Civilization detected at DIGITAL stage.")).toBe("inhabited");
    expect(moodFor(50, "INTERSTELLAR civilization. Attitude: seemingly friendly.")).toBe("inhabited");
    // The one full-knowledge sentence that never says "civilization".
    expect(moodFor(100, "Post-biological intelligence transcending physical limitations.")).toBe("inhabited");
    expect(moodFor(100, "Digital-era civilization with global communication networks.")).toBe("inhabited");
  });
});
