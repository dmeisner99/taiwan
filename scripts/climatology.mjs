// Run once a year or so, and after changing the barge limits. Builds the seasonal baseline from
// 20 years of ERA5 waves and NASA POWER (MERRA-2) wind.
import { readFile, writeFile } from "node:fs/promises";
const zones = JSON.parse(await readFile(new URL("../docs/zones.json", import.meta.url)));
const limits = JSON.parse(await readFile(new URL("../docs/limits.json", import.meta.url)));
const [START, END] = ["2006-01-01", "2025-12-31"];
const MS_TO_KN = 1.943844;
// Daily maxima at which barge offload, the strictest part, is just workable.
const edge = ([good, stop]) => stop + ((good - stop) * limits.workable) / 100;
const WAVE = edge(limits.ops.pier.coastWave), WIND = edge(limits.ops.pier.coastWind);
const get = async (u) => {
  for (let i = 0; ; i++) {
    const r = await fetch(u);
    if (r.ok) return r.json();
    if (i === 3) throw new Error(`${r.status} ${u}`);
    await new Promise((s) => setTimeout(s, 5000 * (i + 1)));
  }
};
const out = { source: "Waves: ERA5 via Open-Meteo. Wind: NASA POWER (MERRA-2)", years: "2006-2025", waveMax: WAVE, windMax: WIND, zones: {} };
for (const [id, z] of Object.entries(zones)) {
  const q = `latitude=${z.sea[0]}&longitude=${z.sea[1]}&start_date=${START}&end_date=${END}&timezone=Asia%2FTaipei`;
  const w = await get(`https://marine-api.open-meteo.com/v1/marine?${q}&daily=wave_height_max&models=era5_ocean`);
  const d8 = (d) => d.replaceAll("-", "");
  const a = await get(`https://power.larc.nasa.gov/api/temporal/daily/point?parameters=WS10M_MAX&community=RE&latitude=${z.sea[0]}&longitude=${z.sea[1]}&start=${d8(START)}&end=${d8(END)}&format=JSON`);
  const t = w.daily.time, wind = t.map((d) => a.properties.parameter.WS10M_MAX[d8(d)]);
  if (wind.some((v) => !(v >= 0)) || w.daily.wave_height_max.some((v) => v == null)) throw new Error("gaps in the record");
  const ok = t.map((_, i) => w.daily.wave_height_max[i] <= WAVE && wind[i] * MS_TO_KN <= WIND);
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
