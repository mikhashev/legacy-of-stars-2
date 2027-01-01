/**
 * What the map itself writes, English: captions of stars, of light in flight and of fleets.
 * One entry per line, `"key": "text",` with the text a JSON string: `tools/i18n/check.py`
 * reads this file line by line. The format of the text is in `../i18n/index.ts`; the same
 * keys, with the same parameters, are in `strings.ru.ts`.
 */
const strings: Record<string, string> = {
  "scene.sol": "Sol",
  "scene.star.distance": "{d, number, 1} ly",
  "scene.star.distance_far": "{d, number} ly",
  "scene.star.seen_as_of": "{distance} · seen as of {y, year}",
  "scene.star.no_reply": "{distance} · no reply so far",
  "scene.target.reached": "{distance} · reached in {y, year}",
  "scene.beam.sent": "Our signal, sent {y, year}",
  "scene.beam.front": "the front is {d, number} ly out",
  "scene.scale.tick": "{d, number} ly",
  "scene.fleet.seen": "launch seen · this light left in {y, year}",
  "scene.fleet.seen_undated": "launch seen",
  "scene.fleet.inferred": "Inferred, not seen",
  "scene.fleet.now": "the fleet now: {d, number} ly from its star at {v, number, 2} c",
  "scene.fleet.now_unknown_speed": "the fleet now: {d, number} ly from its star",
  "scene.fleet.arrives": "arrives by {y, year}",
  "scene.leakage": "Earth's radio leakage · {d, number} ly out",
  "scene.reach": "telescopes resolve new stars out to {d, number} ly",
  "scene.home.title": "The Solar System",
  "scene.home.note": "Logarithmic scale. Orbits are circles at each body's mean distance from the Sun; where a body is on its orbit today is not shown.",
  "scene.home.unit": "One astronomical unit (AU) is the mean distance from the Earth to the Sun: {time} of light.",
  "scene.home.distance": "{au, number, 2} AU from the Sun",
  "scene.home.light": "{time} of light",
  "scene.home.from_earth": "from Earth: {near, number, 2} to {far, number, 2} AU",
  "scene.home.from_earth_light": "{near_time} to {far_time} of light",
  "scene.home.time.s": "{s} s",
  "scene.home.time.ms": "{m} min {s} s",
  "scene.home.time.hm": "{h} h {m} min",
  "scene.home.body.mercury": "Mercury",
  "scene.home.body.venus": "Venus",
  "scene.home.body.earth": "Earth",
  "scene.home.body.mars": "Mars",
  "scene.home.body.jupiter": "Jupiter",
  "scene.home.body.saturn": "Saturn",
  "scene.home.body.uranus": "Uranus",
  "scene.home.body.neptune": "Neptune",
  "scene.home.body.pluto": "Pluto",
};

export default strings;
