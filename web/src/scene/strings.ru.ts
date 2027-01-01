/**
 * What the map itself writes, Russian. The same keys and parameters as `strings.en.ts`, one
 * entry per line for `tools/i18n/check.py`. Written by an agent and not yet read by a person.
 */
const strings: Record<string, string> = {
  "scene.sol": "Солнце",
  "scene.star.distance": "{d, number, 1} св. года",
  "scene.star.distance_far": "{d, plural, one {# св. год} few {# св. года} many {# св. лет} other {# св. года}}",
  "scene.star.seen_as_of": "{distance} · свет {y, year} года",
  "scene.star.no_reply": "{distance} · ответа пока нет",
  "scene.target.reached": "{distance} · дойдёт в {y, year}",
  "scene.beam.sent": "Наш сигнал, отправлен в {y, year}",
  "scene.beam.front": "фронт в {d, plural, one {# св. годе} few {# св. годах} many {# св. годах} other {# св. годах}} от нас",
  "scene.scale.tick": "{d, plural, one {# св. год} few {# св. года} many {# св. лет} other {# св. года}}",
  "scene.fleet.seen": "виден старт · этот свет ушёл в {y, year}",
  "scene.fleet.seen_undated": "виден старт",
  "scene.fleet.inferred": "Расчёт, не наблюдение",
  "scene.fleet.now": "флот сейчас: {d, plural, one {# св. год} few {# св. года} many {# св. лет} other {# св. года}} от своей звезды при {v, number, 2} c",
  "scene.fleet.now_unknown_speed": "флот сейчас: {d, plural, one {# св. год} few {# св. года} many {# св. лет} other {# св. года}} от своей звезды",
  "scene.fleet.arrives": "прибытие к {y, year}",
  "scene.leakage": "радиоутечка Земли · {d, plural, one {# св. год} few {# св. года} many {# св. лет} other {# св. года}} от нас",
  "scene.reach": "телескопы различают новые звёзды до {d, plural, one {# св. года} few {# св. лет} many {# св. лет} other {# св. года}}",
  "scene.home.title": "Солнечная система",
  "scene.home.note": "Логарифмический масштаб. Орбиты показаны окружностями на среднем расстоянии тела от Солнца; где тело на орбите сегодня, не показано.",
  "scene.home.unit": "Одна астрономическая единица (а. е.) — среднее расстояние от Земли до Солнца: свет проходит его за {time}.",
  "scene.home.distance": "{au, number, 2} а. е. от Солнца",
  "scene.home.light": "свет идёт {time}",
  "scene.home.from_earth": "от Земли: от {near, number, 2} до {far, number, 2} а. е.",
  "scene.home.from_earth_light": "свет идёт от {near_time} до {far_time}",
  "scene.home.time.s": "{s} с",
  "scene.home.time.ms": "{m} мин {s} с",
  "scene.home.time.hm": "{h} ч {m} мин",
  "scene.home.body.mercury": "Меркурий",
  "scene.home.body.venus": "Венера",
  "scene.home.body.earth": "Земля",
  "scene.home.body.mars": "Марс",
  "scene.home.body.jupiter": "Юпитер",
  "scene.home.body.saturn": "Сатурн",
  "scene.home.body.uranus": "Уран",
  "scene.home.body.neptune": "Нептун",
  "scene.home.body.pluto": "Плутон",
};

export default strings;
