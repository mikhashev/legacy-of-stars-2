# Legacy of Stars 2

![Legacy of Stars 2](media/legacy_of_stars_v2_variant_1_1280x640_small.jpg)

**[▶ Play in the browser](https://mikhashev.github.io/legacy-of-stars-2/)**: free, nothing to
install, on a computer or a phone, in English or Russian. After the first visit it works offline.

It is August 15, 1977, the night of the WOW! signal. You lead humanity's programme of contact with
other civilizations, and the first decision is whether to reply.

A turn is 25 years and one director. Nothing outruns light, so the answer to your letter, or the
fleet, will find your successor.

[![The sky around the Sun, the programme on Earth and the actions of this generation](media/browser_version_1280x720.jpg)](https://mikhashev.github.io/legacy-of-stars-2/)

## The game

- **Two ways to play.** *The First Three Hundred Years* is a guided start of twelve generations,
  1977 to 2277. The full game has no such limit.
- **You choose how many neighbours we have.** Many young civilizations, as many but ancient, or
  almost none, which is the closest of the three to published estimates. The last two are quiet
  worlds: most letters are never answered.
- **Everyone hides something.** A civilization may only listen, answer carefully, attack in
  silence, or be warm until its fleet is on the way. Silence and questions about where you are
  may be the only signs.
- **News travels at the speed of light.** A launch, a death or an answer is seen only when its
  light arrives. Fleets are slower, and that is all the time you get to prepare.
- **Humanity is a risk too.** Technology outgrows biology, and the programme can lose its funding
  or its people long before anyone replies.

You win by contact, when enough living civilizations have answered, or by understanding, with 15
pieces of evidence on the Fermi paradox. You lose if the programme is closed, if humanity destroys
itself, or if a fleet arrives that you could not stop.

## The science

- The stars are real, and their planets appear in the year they were discovered (NASA Exoplanet
  Archive).
- Every technology says what is known today, what the game assumes, and which papers that comes
  from.
- The rules for travel time and for how far a signal is heard are [proved in Lean](spec/README.md),
  and the engine is tested against them.
- Much is invented, because nobody knows. [spec/numbers.json](spec/numbers.json) says of every
  number in the engine whether it is measured, physics, a model or ours.

## Run it yourself

You need Node.js and Python 3.12.

```bash
git clone https://github.com/mikhashev/legacy-of-stars-2.git
cd legacy-of-stars-2/web
npm ci
npm run build
npm run preview    # http://localhost:4173
```

How it is built and tested: [web/README.md](web/README.md). Design notes and history:
[docs/README.md](docs/README.md). Bug reports and pull requests are welcome.

## Credits

Made by [Mike Shevchenko](https://github.com/mikhashev) using
[Personal Context Technology](https://github.com/mikhashev/personal-context-manager/blob/main/use-cases/game-development/README.md).
Inspired by the [SETI Institute](https://www.seti.org), the
[WOW! signal](https://en.wikipedia.org/wiki/Wow!_signal), David Brin's "The Great Silence" (1983)
and Liu Cixin's "Dark Forest".

[MIT License](LICENSE)
