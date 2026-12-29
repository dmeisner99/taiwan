import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { lerp, parseMetar, parseStorms, parseBuoys, checkModel, findPositions } from "../scripts/update.mjs";
const G = createRequire(import.meta.url)("../docs/score.js");
const limits = JSON.parse(await readFile(new URL("../docs/limits.json", import.meta.url)));
const calm = { wave: 0.3, wind: 5, coastWave: 0.3, coastWind: 5, landWind: 5, vis: 10, ceil: 10000, fog: 0 };

test("ramp works in both directions and clamps", () => {
  assert.equal(G.ramp(0.9, [0.9, 1.5]), 100);
  assert.ok(Math.abs(G.ramp(1.2, [0.9, 1.5]) - 50) < 1e-9);
  assert.equal(G.ramp(9, [0.9, 1.5]), 0);
  assert.equal(G.ramp(3, [5, 1]), 50);
  assert.equal(G.ramp(null, [5, 1]), null);
});
test("calm weather opens every operation", () => {
  for (const op of Object.values(limits.ops)) assert.equal(G.scoreOp(op, calm).score, 100);
  assert.equal(G.scoreLanding(limits, calm).score, 100);
});
test("the worst factor decides, and rough seas shut landings but not patrols", () => {
  const rough = { ...calm, wave: 2.4, coastWave: 2.4 };
  const l = G.scoreLanding(limits, rough);
  assert.equal(l.score, 0); assert.equal(l.limit, "coastWave");
  assert.equal(G.scoreOp(limits.ops.patrol, rough).score, 100);
});
test("a missing factor is reported, and missing waves give no landing score", () => {
  assert.deepEqual(G.scoreOp(limits.ops.helo, { ...calm, ceil: null }).missing, ["ceil"]);
  assert.equal(G.scoreLanding(limits, { ...calm, coastWave: null, coastWind: null, vis: null, fog: null }).score, null);
});
test("longest spell breaks on gaps and low scores", () => {
  assert.deepEqual(G.longestSpell([60, 60, 10, 50, 55, 70, null, 90], 50, 3), { hours: 9, start: 3 });
  assert.deepEqual(G.longestSpell([0, 0], 50, 3), { hours: 0, start: null });
});
test("interpolation refuses to bridge long gaps", () => {
  const h = 3600e3;
  assert.equal(lerp([[0, 0], [6 * h, 6]], 3 * h), 3);
  assert.equal(lerp([[0, 0], [12 * h, 6]], 3 * h), null);
  assert.equal(lerp([[0, 0]], h), null);
});
test("METAR parsing: gusts, fog, ceiling and clear sky", () => {
  const m = parseMetar({ icaoId: "X", obsTime: 0, rawOb: "", wspd: 10, wgst: 22, visib: 0.25, clouds: [{ cover: "SCT", base: 100 }, { cover: "BKN", base: 200 }] });
  assert.equal(m.wind, 22); assert.equal(m.vis, 0.4); assert.equal(m.ceil, 200);
  assert.equal(parseMetar({ obsTime: 0, visib: "6+", clouds: [] }).ceil, 10000);
  assert.equal(parseMetar({ obsTime: 0, visib: "6+", clouds: [] }).vis, 10);
});
test("storm names are read, and an unreadable storm is flagged", () => {
  assert.deepEqual(parseStorms("<b>Super Typhoon 24W (Kong-rey) Warning #12</b> Typhoon 25W (Yinxing)").storms, ["Super Typhoon Kong-rey", "Typhoon Yinxing"]);
  assert.deepEqual(parseStorms("No Active Tropical Warnings in the Northwest Pacific"), { storms: [], unread: false });
  assert.equal(parseStorms("System 26W something new").unread, true);
});
test("tied factors are all named", () => {
  assert.deepEqual(G.scoreLanding(limits, { ...calm, coastWave: 1.8, coastWind: 26, vis: 0.4 }).limits, ["coastWave", "coastWind", "vis"]);
});
test("barge offload is just workable at the top of sea state 3", () => {
  assert.equal(G.scoreOp(limits.ops.pier, { ...calm, coastWave: 1.25 }).score, 50);
});
test("amphibious vehicles can go in seas that stop the barges", () => {
  const c = { ...calm, coastWave: 1.7 };
  assert.ok(G.scoreOp(limits.ops.swim, c).score >= limits.workable);
  assert.equal(G.scoreOp(limits.ops.pier, c).score, 0);
});
test("buoy feed: gaps become null, wind becomes knots, readings are sorted", async () => {
  const b = parseBuoys(JSON.parse(await readFile(new URL("fixtures/buoys.json", import.meta.url))));
  assert.deepEqual(b.C6AH2.map((r) => r.wave), [1.9, 1.5]);
  assert.equal(b.C6AH2[1].wind, 5.2); assert.equal(b.C6AH2[1].period, 6.6);
  assert.equal(new Date(b.C6AH2[1].t).toISOString(), "2026-12-12T18:00:00.000Z");
  assert.ok(b["1456"].every((r) => r.wave === null && r.wind === null));
});
test("model check: bias is model minus buoy and needs 12 hours", () => {
  const h = 3600e3, obs = [...Array(12).keys()].map((i) => ({ t: i * h, wave: 1 })), model = obs.map((o, i) => [o.t, i % 2 ? 1.4 : 1]);
  assert.deepEqual(checkModel(obs, model), { hours: 12, bias: 0.2, miss: 0.2 });
  assert.equal(checkModel(obs.slice(1), model), null);
});
test("buoy positions are found at any depth", () => {
  assert.deepEqual(findPositions({ a: [{ Station: { StationID: "X", StationLatitude: "24.2", StationLongitude: "120.4" } }, { StationID: "Y" }] }), { X: [24.2, 120.4] });
});
test("only the current step uses the near-shore buoy, and only that buoy", () => {
  const z = { wave: [2, 2], wind: [5, 5], coastWave: [1.4, 1.5], coastWind: [5, 5], landWind: [5, 5], fog: [0, 0], obs: [], buoys: [{ id: "A", main: true, wave: 0.8 }, { id: "B", main: false, wave: 3 }] };
  assert.equal(G.condition(z, 0).coastWave, 0.8); assert.equal(G.condition(z, 1).coastWave, 1.5); assert.equal(G.condition(z, 0).wave, 2);
  z.buoys[0].wave = null; assert.equal(G.condition(z, 0).coastWave, 1.4);
});
