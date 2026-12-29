# Taiwan Strait weather gauge

An index of current and forecast weather conditions for a landing on Taiwan and other weather-dependent operations. It covers three zones over nine days and uses open data only.

**The index measures weather conditions only. It supports no inference about intent or likelihood.**

## Method

- Each factor scores 100 at or better than its *favorable* threshold and 0 at or beyond its *prohibitive* threshold, with linear interpolation between them.
- Each operation takes the score of its most limiting factor.
- The full-landing score is the lowest of ship crossing, amphibious vehicles, landing craft and barge offload.
- Scores of 50 or above are classed as workable. A landing is assumed to require 72 consecutive workable hours.

All thresholds are in [`docs/limits.json`](docs/limits.json) with their basis. The amphibious vehicle, hovercraft and barge wave thresholds draw on open-source reporting about Chinese equipment. The remainder are assumed.

## Data

| Input | Source | Key needed |
|---|---|---|
| Waves, 9 days | Open-Meteo marine forecast (free for non-commercial use, CC BY 4.0) | No |
| Wind and fog, 9 days | MET Norway (CC BY 4.0) | No |
| Airport reports | NOAA Aviation Weather Center | No |
| Typhoon warnings | Joint Typhoon Warning Center | No |
| 20-year baseline | ERA5 waves through Open-Meteo, NASA POWER (MERRA-2) wind | No |
| Buoys, last 48 hours | Taiwan Central Weather Administration, dataset O-B0075-001 | Free key |

The buoy key is read from the `CWA_API_KEY` environment variable, which the update workflow takes from the repository secret of the same name. Without it, the gauge uses model waves only.

Each update verifies the wave model against every buoy over the preceding 48 hours and reports bias and mean absolute error.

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

## Threshold sources

- **Barges:** [CMSI Note 14](https://digital-commons.usnwc.edu/cmsi-notes/14/), US Naval War College. Identifies sea state 3 as a possible upper limit for offload.
- **Civilian landing craft:** [CMSI Note 18](https://digital-commons.usnwc.edu/cgi/viewcontent.cgi?article=1017&context=cmsi-notes). Describes the maximum sea state as unclear from public sources. A 42 m US craft designed for sea state 3 serves as a proxy.
- **Amphibious vehicles:** [USNI Proceedings, April 2026](https://www.usni.org/magazines/proceedings/2026/april/train-heavyweight-bout). Reports a sea state 4 rating.
- **Hovercraft:** [GlobalSecurity](https://www.globalsecurity.org/military/world/china/type-726-design.htm). Reports full speed up to sea state 3; unattributed.
- **Parachute drops:** [US Army FM 90-26](https://www.globalsecurity.org/military/library/policy/army/fm/90-26/Appb.htm). US training limit of 13 knots, gusts included.

## Limitations

- Landing operations are assessed at one near-shore point per zone, co-located with a buoy. Crossings and patrols use one mid-strait point. Near-shore waves averaged 20 to 29% lower than mid-strait in the 2022 to 2025 model archive.
- Current near-shore waves come from the buoy when available. Forecast values come from a numerical model. Neither represents surf at a specific beach.
- The seasonal baseline describes the open strait and is conservative for coastal operations.
- Airport visibility and cloud observations apply to the current assessment only. Low cloud is excluded from the forecast, which biases later air-operation scores high.
- Tides, currents, precipitation and daylight are not modeled.
- The scores have not been validated against past exercises or landings. `history.csv` records each assessment to support that work.
