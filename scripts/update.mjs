// Pulls the live feeds, writes docs/data/latest.json and adds one row to docs/data/history.csv.
import { readFile, writeFile, appendFile, access } from "node:fs/promises";
import { createRequire } from "node:module";
const G = createRequire(import.meta.url)("../docs/score.js");
const at = (p) => new URL(`../docs/${p}`, import.meta.url);
const UA = "taiwan-strait-weather-gauge/0.1 github.com/dmeisner99/taiwan";
const STEP = 3, DAYS = 9, MS_TO_KN = 1.943844, HOUR = 3600e3;

const zones = JSON.parse(await readFile(at("zones.json")));
const limits = JSON.parse(await readFile(at("limits.json")));

async function get(url, as = "json", headers = {}) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": UA, ...headers }, signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r[as]();
    } catch (e) {
      if (i === 2) throw new Error(`${new URL(url).host}: ${e.message}`);
      await new Promise((s) => setTimeout(s, 3000 * (i + 1)));
    }
  }
}

// Straight-line interpolation. Returns null outside the series or across a gap wider than maxGap hours.
export function lerp(series, t, maxGap = 6) {
  for (let i = 0; i < series.length; i++) {
    const [a, va] = series[i];
    if (a === t) return va;
    if (a > t) {
      if (i === 0) return null;
      const [b, vb] = series[i - 1];
      if (va == null || vb == null || a - b > maxGap * HOUR) return null;
      return vb + ((va - vb) * (t - b)) / (a - b);
    }
  }
  return null;
}

export function parseMetar(m) {
  const visKm = m.visib == null ? null : typeof m.visib === "string" && m.visib.endsWith("+") ? 10 : Math.min(10, +m.visib * 1.609344);
  const bases = (m.clouds ?? []).filter((c) => ["BKN", "OVC", "OVX", "VV"].includes(c.cover) && c.base != null).map((c) => c.base);
  return {
    id: m.icaoId, time: new Date(m.obsTime * 1000).toISOString(), raw: m.rawOb,
    wind: m.wspd == null ? null : Math.max(+m.wspd, +(m.wgst ?? 0)),
    vis: Number.isFinite(visKm) ? +visKm.toFixed(1) : null,
    ceil: bases.length ? Math.min(...bases) : m.clouds ? 10000 : null, // no broken or overcast layer reported
  };
}

const metno = async ([lat, lon]) => {
  const d = await get(`https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${lat}&lon=${lon}`);
  const pick = (k, f = 1) => d.properties.timeseries.map((s) => [Date.parse(s.time), s.data.instant.details[k] == null ? null : s.data.instant.details[k] * f]);
  return { wind: pick("wind_speed", MS_TO_KN), fog: pick("fog_area_fraction").filter((x) => x[1] != null), issued: d.properties.meta.updated_at };
};

// The feed names West Pacific storms like "Typhoon 24W (Kong-rey) Warning #12".
export function parseStorms(rss) {
  const names = [...rss.matchAll(/(Super Typhoon|Typhoon|Tropical Storm|Tropical Depression)\s+\d{2}W\s*\(([^)]+)\)/gi)].map((m) => `${m[1]} ${m[2]}`);
  return { storms: [...new Set(names)], unread: !names.length && /\b\d{2}W\b/.test(rss) };
}

// Taiwan's Central Weather Administration. The key goes in a header, never in the address.
const cwa = (path) => get(`https://opendata.cwa.gov.tw/${path}`, "json", { Authorization: process.env.CWA_API_KEY });

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; }; // the feed writes "None" or "-" for gaps

// Station ID -> readings, oldest first. Wind arrives in metres per second.
export function parseBuoys(json) {
  const out = {};
  for (const { Station, StationObsTimes } of json.Records.SeaSurfaceObs.Location) {
    const kn = (v) => (num(v) == null ? null : +(num(v) * MS_TO_KN).toFixed(1));
    out[Station.StationID] = StationObsTimes.StationObsTime.map(({ DateTime, WeatherElements: e }) => ({
      t: Date.parse(DateTime), wave: num(e.WaveHeight), period: num(e.WavePeriod), wind: kn(e.PrimaryAnemometer?.WindSpeed), gust: kn(e.PrimaryAnemometer?.MaximumWindSpeed),
    })).sort((a, b) => a.t - b.t);
  }
  return out;
}

// How far the wave model has been from a buoy. Positive bias means the model reads too high.
export function checkModel(readings, model) {
  const d = [];
  for (const r of readings) {
    const m = r.wave == null ? null : lerp(model, r.t, 1);
    if (m != null) d.push(m - r.wave);
  }
  if (d.length < 12) return null;
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  return { hours: d.length, bias: +mean(d).toFixed(2), miss: +mean(d.map(Math.abs)).toFixed(2) };
}

// The station list nests differently from the readings, so search it for anything with an ID and a position.
export function findPositions(node, out = {}) {
  if (Array.isArray(node)) node.forEach((n) => findPositions(n, out));
  else if (node && typeof node === "object") {
    const key = (re) => Object.keys(node).find((k) => re.test(k));
    const [lat, lon] = [num(node[key(/latitude$/i)]), num(node[key(/longitude$/i)])];
    if (node.StationID && lat != null && lon != null) out[node.StationID] = [lat, lon];
    Object.values(node).forEach((n) => findPositions(n, out));
  }
  return out;
}

async function readBuoys(now, soft, errors) {
  if (!process.env.CWA_API_KEY) return {};
  const ids = Object.values(zones).flatMap((z) => Object.keys(z.buoys ?? {}));
  const json = await soft("Buoys", cwa(`api/v1/rest/datastore/O-B0075-001?format=JSON&StationID=${ids.join()}`), null);
  if (!json) return {};
  const readings = parseBuoys(json);
  // Buoy positions rarely change, so look them up once and keep them.
  const file = at("data/buoy-positions.json");
  let pos = {};
  try { pos = JSON.parse(await readFile(file)); } catch {}
  if (ids.some((id) => readings[id] && !pos[id])) {
    const all = findPositions(await soft("Buoy positions", cwa("fileapi/v1/opendataapi/O-B0076-001?format=JSON"), {}));
    for (const id of ids) if (all[id]) pos[id] = all[id];
    await writeFile(file, JSON.stringify(pos) + "\n");
  }
  const known = ids.filter((id) => readings[id] && pos[id]);
  let models = [];
  if (known.length) {
    const q = (k) => known.map((id) => pos[id][k]).join();
    models = [await soft("Buoy check", get(`https://marine-api.open-meteo.com/v1/marine?latitude=${q(0)}&longitude=${q(1)}&hourly=wave_height&past_days=2&forecast_days=1&timezone=GMT`), [])].flat();
  }
  const out = {};
  for (const id of ids) {
    const r = readings[id];
    if (!r) { errors.push(`Buoy ${id}: not in the feed`); continue; }
    const last = r.filter((x) => x.wave != null && now - x.t < 3 * HOUR && x.t <= now).at(-1);
    const m = models[known.indexOf(id)];
    const check = m?.hourly ? checkModel(r, m.hourly.time.map((t, i) => [Date.parse(t + "Z"), m.hourly.wave_height[i]])) : null;
    if (last || check) out[id] = { time: last ? new Date(last.t).toISOString() : null, wave: last?.wave ?? null, period: last?.period ?? null, wind: last?.wind ?? null, check };
  }
  return out;
}

async function main() {
  const now = Date.now();
  const t0 = Math.floor(now / (STEP * HOUR)) * STEP * HOUR;
  const times = Array.from({ length: (DAYS * 24) / STEP }, (_, i) => t0 + i * STEP * HOUR);
  const sample = times.map((t, i) => (i ? t : now)); // the first block is read at the current time
  const errors = [];
  const soft = async (label, p, fallback) => { try { return await p; } catch (e) { errors.push(`${label}: ${e.message}`); return fallback; } };

  const ids = Object.values(zones).flatMap((z) => z.stations);
  const metars = (await soft("Airport reports", get(`https://aviationweather.gov/api/data/metar?ids=${ids.join()}&format=json`), []))
    .map(parseMetar).filter((m) => now - Date.parse(m.time) < 3 * HOUR);
  const rss = await soft("Typhoon warnings", get("https://www.metoc.navy.mil/jtwc/rss/jtwc.rss", "text"), null);
  const tc = rss == null ? { storms: null } : parseStorms(rss);
  if (tc.unread) errors.push("Typhoon warnings: a storm is listed but its name could not be read");

  const buoys = await readBuoys(now, soft, errors);
  const out = { generated: new Date(now).toISOString(), stepHours: STEP, start: new Date(t0).toISOString(), storms: tc.storms, zones: {}, errors };
  for (const [id, z] of Object.entries(zones)) {
    // Waves and sea wind are required: without them there is no honest score, so let the run fail.
    const w = await get(`https://marine-api.open-meteo.com/v1/marine?latitude=${z.sea[0]}&longitude=${z.sea[1]}&hourly=wave_height,wave_period&forecast_days=11&timezone=GMT`);
    const ser = (k) => w.hourly.time.map((t, i) => [Date.parse(t + "Z"), w.hourly[k][i]]);
    const [wave, period] = [ser("wave_height"), ser("wave_period")];
    const c = await get(`https://marine-api.open-meteo.com/v1/marine?latitude=${z.coast[0]}&longitude=${z.coast[1]}&hourly=wave_height&forecast_days=11&timezone=GMT`);
    const coastWave = c.hourly.time.map((t, i) => [Date.parse(t + "Z"), c.hourly.wave_height[i]]);
    const sea = await metno(z.sea), coast = await metno(z.coast);
    const land = await soft(`${z.name} land wind`, metno(z.land), { wind: [], fog: [] });
    const r = (v, n = 1) => (v == null ? null : +v.toFixed(n));
    const read = (series, n) => sample.map((t) => r(lerp(series, Math.max(t, series[0]?.[0] ?? t)), n));
    out.zones[id] = {
      obs: z.stations.map((s) => metars.find((m) => m.id === s)).filter(Boolean),
      buoys: Object.entries(z.buoys ?? {}).filter(([b]) => buoys[b]).map(([b, name]) => ({ id: b, name, main: b === Object.keys(z.buoys)[0], ...buoys[b] })),
      wave: read(wave, 2), period: read(period), wind: read(sea.wind), coastWave: read(coastWave, 2), coastWind: read(coast.wind), landWind: read(land.wind), fog: read(coast.fog, 0), windIssued: sea.issued,
    };
    if (["wave", "wind", "coastWave", "coastWind"].some((k) => out.zones[id][k][0] == null)) throw new Error(`${z.name}: no current wave or wind value`);
  }
  await writeFile(at("data/latest.json"), JSON.stringify(out) + "\n");

  const rows = Object.entries(out.zones).map(([id, z]) => {
    const s = z.wave.map((_, i) => G.scoreLanding(limits, G.condition(z, i)));
    const b = G.buoyNow(z);
    const spell = G.longestSpell(s.map((x) => x.score), limits.workable, STEP);
    return [out.generated, id, Math.round(s[0].score), s[0].op, s[0].limit, spell.hours, z.wave[0], z.wind[0], b?.id ?? "", b?.wave ?? "", z.buoys.find((x) => x.main)?.check?.bias ?? "", z.coastWave[0], z.coastWind[0]].join();
  });
  const hist = at("data/history.csv");
  try { await access(hist); } catch { await writeFile(hist, "generated_utc,zone,landing_score,worst_part,worst_factor,longest_spell_h,open_wave_m,open_wind_kn,buoy,buoy_wave_m,model_bias_m,coast_wave_m,coast_wind_kn\n"); }
  await appendFile(hist, rows.join("\n") + "\n");
  console.log(rows.join("\n")); if (errors.length) console.warn(errors.join("\n"));
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) await main();
