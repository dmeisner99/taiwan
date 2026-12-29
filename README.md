# Taiwan Strait weather gauge

Rates how far current and forecast weather would allow a landing on Taiwan and other weather-dependent operations, using open data only. It covers three zones over nine days.

**Workable weather is not a sign of intent.** The gauge only says whether weather would stop an attempt.

## How it scores

- Each factor has a *good* value (scores 100) and a *stop* value (scores 0), with a straight line between.
- An operation scores as its **worst** factor.
- A full landing scores as the worst of ship crossing, amphibious vehicles, landing craft and barge offload.
- 50 or more counts as workable. A landing is assumed to need 72 hours in a row.

All limits are in [`docs/limits.json`](docs/limits.json), each with its basis. The amphibious vehicle, hovercraft and barge wave limits draw on published sources about Chinese equipment. The rest are assumptions, so please challenge them.

## Data

| Input | Source | Key needed |
|---|---|---|
| Waves, 9 days | Open-Meteo marine forecast (free for non-commercial use, CC BY 4.0) | No |
| Wind and fog, 9 days | MET Norway (CC BY 4.0) | No |
| Airport reports | NOAA Aviation Weather Center | No |
| Typhoon warnings | Joint Typhoon Warning Center | No |
| 20-year baseline | ERA5 waves through Open-Meteo, NASA POWER (MERRA-2) wind | No |
| Buoys, last 48 hours | Taiwan Central Weather Administration, dataset O-B0075-001 | Free key |

The buoy key is read from the `CWA_API_KEY` environment variable, which the update workflow takes from the repository secret of the same name. Without it the gauge still runs, using model waves only.

Each update also compares the wave model with every buoy over the last 48 hours and shows the average error.

NOAA's buoy feed had no stations in the strait when checked on 29 December 2026.

## Run it

Needs Node 20 or later. There is nothing to install.

```
npm test
npm run update        # writes docs/data/latest.json, adds to docs/data/history.csv
npm run climatology   # rebuilds the seasonal baseline; rerun after changing the barge limits
npx serve docs        # opens the page locally
```

`.github/workflows/update.yml` refreshes the data every three hours and publishes `docs` to GitHub Pages at <https://dmeisner99.github.io/taiwan/>. Pages must be set to deploy from GitHub Actions under Settings, Pages.

## Where the limits come from

- **Barges:** [CMSI Note 14](https://digital-commons.usnwc.edu/cmsi-notes/14/), US Naval War College. Sea state 3 may be the upper limit for offloading.
- **Civilian landing craft:** [CMSI Note 18](https://digital-commons.usnwc.edu/cgi/viewcontent.cgi?article=1017&context=cmsi-notes). No limit is published; a smaller US craft is designed for sea state 3.
- **Amphibious vehicles:** [USNI Proceedings, April 2026](https://www.usni.org/magazines/proceedings/2026/april/train-heavyweight-bout). Rated for sea state 4.
- **Hovercraft:** [GlobalSecurity](https://www.globalsecurity.org/military/world/china/type-726-design.htm). Full speed up to sea state 3; no named source.
- **Parachutes:** [US Army FM 90-26](https://www.globalsecurity.org/military/library/policy/army/fm/90-26/Appb.htm). 13 knots, gusts included.

## Known gaps

- Beach and barge work is scored on one near-shore point per zone, at a buoy. Ship crossings use one mid-strait point. Near-shore waves ran 20 to 29% lower than mid-strait in the 2022 to 2025 model record.
- Current near-shore waves come from the buoy when it is reporting. Forecasts are model values. Neither is beach surf.
- The seasonal baseline describes the open strait, so it understates calm days near shore.
- Airport visibility and cloud count only toward the current reading. Low cloud isn't forecast, so later air scores run optimistic.
- Tides, currents, rain and darkness aren't scored.
- The scores haven't been tested against past exercises or landings. `history.csv` is there to make that possible.
