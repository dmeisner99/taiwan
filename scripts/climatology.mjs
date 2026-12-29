// Run once a year or so. Builds the seasonal baseline from 20 years of ERA5 waves and wind.
import { readFile, writeFile } from "node:fs/promises";
const zones = JSON.parse(await readFile(new URL("../docs/zones.json", import.meta.url)));
const [START, END] = ["2006-01-01", "2025-12-31"];
const WAVE = 1.2, WIND = 16.5; // daily maxima at which the pier offload, the strictest part, scores 50
const get = async (u) => {
  for (let i = 0; ; i++) {
    const r = await fetch(u);
    if (r.ok) return r.json();
    if (i === 3) throw new Error(`${r.status} ${u}`);
    await new Promise((s) => setTimeout(s, 5000 * (i + 1)));
  }
};
const out = { source: "ERA5 reanalysis via Open-Meteo", years: "2006-2025", waveMax: WAVE, windMax: WIND, zones: {} };
for (const [id, z] of Object.entries(zones)) {
  const q = `latitude=${z.sea[0]}&longitude=${z.sea[1]}&start_date=${START}&end_date=${END}&timezone=Asia%2FTaipei`;
  const w = await get(`https://marine-api.open-meteo.com/v1/marine?${q}&daily=wave_height_max&models=era5_ocean`);
  const a = await get(`https://archive-api.open-meteo.com/v1/archive?${q}&daily=wind_speed_10m_max&wind_speed_unit=kn&models=era5`);
  const t = w.daily.time;
  if (t.join() !== a.daily.time.join()) throw new Error("dates differ");
  const ok = t.map((_, i) => w.daily.wave_height_max[i] <= WAVE && a.daily.wind_speed_10m_max[i] <= WIND);
  const run3 = ok.map(() => false);
  for (let i = 0; i < ok.length; ) {
    if (!ok[i]) { i++; continue; }
    let j = i; while (j < ok.length && ok[j]) j++;
    if (j - i >= 3) run3.fill(true, i, j);
    i = j;
  }
  const share = (arr, keep) => { let n = 0, k = 0; t.forEach((d, i) => { if (keep(d)) { n++; k += arr[i]; } }); return +(100 * k / n).toFixed(1); };
  const months = [...Array(12).keys()].map((m) => (d) => +d.slice(5, 7) === m + 1);
  const halves = [...Array(24).keys()].map((h) => (d) => +d.slice(5, 7) === (h >> 1) + 1 && (+d.slice(8) > 15) === !!(h & 1));
  out.zones[id] = { day: months.map((f) => share(ok, f)), run3: months.map((f) => share(run3, f)), run3Half: halves.map((f) => share(run3, f)) };
}
await writeFile(new URL("../docs/data/climatology.json", import.meta.url), JSON.stringify(out) + "\n");
for (const [k, v] of Object.entries(out.zones)) console.log(k, "\n day ", v.day.join(" "), "\n run3", v.run3.join(" "), "\n half", v.run3Half.join(" "));
