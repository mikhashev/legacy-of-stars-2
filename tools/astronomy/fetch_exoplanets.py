"""
Known planets of the catalogue's stars, from the NASA Exoplanet Archive.

    python tools/astronomy/fetch_exoplanets.py        rewrites data/exoplanets.json

One row per planet: the letter, the year of discovery, the semi-major axis of the orbit in
astronomical units, and whether the archive flags its existence as disputed. A star whose row
in the archive does not exist is absent from the file: nothing is made up for it. The hosts
are matched by name below, never by position, so a companion star's planets cannot slip in.
"""
import datetime
import json
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SERVICE = "https://exoplanetarchive.ipac.caltech.edu/TAP/sync"
#: The game's star -> the archive's `hostname`.
HOSTS = {
    "Proxima Centauri": "Proxima Cen", "Barnard's Star": "Barnard's star", "Epsilon Eridani": "eps Eri",
    "Lacaille 9352": "GJ 887", "Lalande 21185": "GJ 411", "Luyten's Star": "GJ 273", "Ross 128": "Ross 128", "Struve 2398": "Gl 725 A", "Groombridge 34": "GJ 15 A",
    "Epsilon Indi": "eps Ind A", "Tau Ceti": "tau Cet", "GJ 1061": "GJ 1061", "YZ Ceti": "YZ Cet",
    "Teegarden's Star": "Teegarden's Star", "Kapteyn's Star": "Kapteyn", "Wolf 1061": "Wolf 1061",
    "TZ Arietis": "GJ 9066", "Gliese 687": "GJ 687", "Gliese 674": "GJ 674", "Gliese 876": "GJ 876",
    "GJ 1002": "GJ 1002", "Gliese 832": "GJ 832", "82 G. Eridani": "HD 20794", "Gliese 581": "GJ 581",
    "HD 219134": "HD 219134", "Gliese 667 C": "GJ 667 C", "61 Virginis": "61 Vir", "Pollux": "HD 62509",
    "Gliese 86": "GJ 86", "HD 69830": "HD 69830", "TRAPPIST-1": "TRAPPIST-1", "55 Cancri": "55 Cnc",
    "HD 40307": "HD 40307", "Upsilon Andromedae": "ups And", "Gamma Cephei": "gam Cep",
    "47 Ursae Majoris": "47 UMa", "Mu Arae": "HD 160691", "51 Pegasi": "51 Peg", "Tau Bootis": "tau Boo",
    "Iota Horologii": "HR 810", "Rho Coronae Borealis": "rho CrB", "70 Virginis": "70 Vir",
    "Epsilon Reticuli": "HD 27442", "Pi Mensae": "HD 39091", "Beta Pictoris": "bet Pic",
    "HD 189733": "HD 189733", "Aldebaran": "alf Tau", "HD 134987": "HD 134987", "HD 216437": "HD 216437",
    "HD 82943": "HD 82943", "HD 10180": "HD 10180", "HD 209458": "HD 209458",
}


def main() -> None:
    query = ("select pl_name,hostname,disc_year,pl_orbsmax,pl_controv_flag from pscomppars "
             "where sy_dist<50.5 and pl_orbsmax is not null")
    url = SERVICE + "?" + urllib.parse.urlencode({"query": query, "format": "json"})
    with urllib.request.urlopen(url, timeout=120) as answer:
        rows = json.load(answer)
    stars = {}
    for star, host in HOSTS.items():
        planets = [{"letter": row["pl_name"].rsplit(" ", 1)[1], "year": int(row["disc_year"]),
                    "au": round(float(row["pl_orbsmax"]), 4), "disputed": bool(row["pl_controv_flag"])}
                   for row in rows if row["hostname"] == host]
        if not planets:
            raise SystemExit(f"the archive has no planets for {star} ({host})")
        stars[star] = sorted(planets, key=lambda planet: planet["au"])
    head = {"source": "NASA Exoplanet Archive, Planetary Systems Composite Parameters (pscomppars)",
            "url": "https://exoplanetarchive.ipac.caltech.edu/", "retrieved": datetime.date.today().isoformat()}
    lines = [f" {json.dumps(key)}: {json.dumps(value)}," for key, value in head.items()]
    body = ",\n".join(f"  {json.dumps(star)}: {json.dumps(planets)}" for star, planets in stars.items())
    text = "{\n" + "\n".join(lines) + '\n "stars": {\n' + body + "\n }\n}\n"
    (ROOT / "data" / "exoplanets.json").write_text(text, encoding="utf-8", newline="\n")
    print(f"{len(stars)} stars, {sum(map(len, stars.values()))} planets")


if __name__ == "__main__":
    main()
