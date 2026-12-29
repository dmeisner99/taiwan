# Taiwan Strait weather gauge

Rates how far current and forecast weather would allow a landing on Taiwan and other weather-dependent operations, using open data only. It covers three zones over nine days.

**Workable weather is not a sign of intent.** The gauge only says whether weather would stop an attempt.

## How it scores

- Each factor has a *good* value (scores 100) and a *stop* value (scores 0), with a straight line between.
- An operation scores as its **worst** factor.
- A full landing scores as the worst of ship crossing, beach landing and barge offload.
- 50 or more counts as workable. A landing is assumed to need 72 hours in a row.

All limits are in [`docs/limits.json`](docs/limits.json), each with its basis. Most are assumptions, so please challenge them.

## Data

| Input | Source | Key needed |
|---|---|---|
| Waves, 9 days | Open-Meteo marine forecast (free for non-commercial use, CC BY 4.0) | No |
| Wind and fog, 9 days | MET Norway (CC BY 4.0) | No |
| Airport reports | NOAA Aviation Weather Center | No |
| Typhoon warnings | Joint Typhoon Warning Center | No |
| 20-year baseline | ERA5 through Open-Meteo | No |
| Buoys (not connected yet) | Taiwan Central Weather Administration, dataset O-B0075-001 | Free key |

NOAA's buoy feed had no stations in the strait when checked on 29 December 2026.

## Run it

Needs Node 20 or later. There is nothing to install.

```
npm test
npm run update        # writes docs/data/latest.json, adds to docs/data/history.csv
npm run climatology   # rebuilds the seasonal baseline
npx serve docs        # opens the page locally
```

To host it, turn on GitHub Pages for the `docs` folder of `main`. To refresh it automatically, uncomment the schedule in `.github/workflows/update.yml`.

## Known gaps

- Waves are model values for one point per zone, not measurements or beach surf.
- Airport visibility and cloud count only toward the current reading. Low cloud isn't forecast, so later air scores run optimistic.
- Tides, currents, rain and darkness aren't scored.
- The scores haven't been tested against past exercises or landings. `history.csv` is there to make that possible.
