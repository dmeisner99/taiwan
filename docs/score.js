// Shared by the page and the updater, so there is only one scoring rule.
(function (root) {
  const FACTORS = ["wave", "coastWave", "wind", "coastWind", "landWind", "vis", "ceil", "fog"];

  // 100 at good, 0 at stop, straight line between. Works in either direction.
  function ramp(value, [good, stop]) {
    if (value == null || !Number.isFinite(value)) return null;
    if (good === stop) return value <= good ? 100 : 0;
    return Math.max(0, Math.min(100, (100 * (stop - value)) / (stop - good)));
  }

  // An operation is only as good as its worst factor. Missing factors are listed, not guessed.
  function scoreOp(op, cond) {
    let score = null, limit = null;
    const missing = [];
    for (const f of FACTORS) {
      if (!op[f]) continue;
      const s = ramp(cond[f], op[f]);
      if (s == null) { missing.push(f); continue; }
      if (score == null || s < score) { score = s; limit = f; }
    }
    return { score, limit, missing };
  }

  // A full landing needs every part to work at the same time.
  function scoreLanding(limits, cond) {
    let out = { score: null, limit: null, op: null };
    for (const id of limits.landing) {
      const r = scoreOp(limits.ops[id], cond);
      if (r.score == null) return { score: null, limit: null, op: id };
      if (out.score == null || r.score < out.score) out = { score: r.score, limit: r.limit, op: id };
    }
    // Several factors can be equally bad. Name them all.
    out.limits = FACTORS.filter((f) => limits.landing.some((id) => {
      const s = limits.ops[id][f] ? ramp(cond[f], limits.ops[id][f]) : null;
      return s != null && s <= out.score + 0.5;
    }));
    return out;
  }

  // Longest unbroken spell at or above the workable score.
  function longestSpell(scores, workable, stepHours) {
    let best = { hours: 0, start: null }, start = null;
    for (let i = 0; i <= scores.length; i++) {
      const ok = i < scores.length && scores[i] != null && scores[i] >= workable;
      if (ok && start == null) start = i;
      if (!ok && start != null) {
        const hours = (i - start) * stepHours;
        if (hours > best.hours) best = { hours, start };
        start = null;
      }
    }
    return best;
  }

  // The buoy at the zone's near-shore point, if it has a current wave reading. The others are for comparison only.
  const buoyNow = (zone) => (zone.buoys ?? []).find((b) => b.main && b.wave != null) ?? null;

  // Conditions at one step. Buoy and airport readings describe the present, so only step 0 uses them.
  function condition(zone, i) {
    const o = i === 0 ? zone.obs?.[0] : null, b = i === 0 ? buoyNow(zone) : null;
    return { wave: zone.wave[i], wind: zone.wind[i], coastWave: b?.wave ?? zone.coastWave[i], coastWind: zone.coastWind[i], landWind: o?.wind ?? zone.landWind[i], vis: o?.vis ?? null, ceil: o?.ceil ?? null, fog: zone.fog[i] };
  }

  const api = { ramp, buoyNow, condition, scoreOp, scoreLanding, longestSpell, FACTORS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Gauge = api;
})(typeof self !== "undefined" ? self : this);
