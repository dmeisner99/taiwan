import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { lerp, parseMetar, parseStorms } from "../scripts/update.mjs";
const G = createRequire(import.meta.url)("../docs/score.js");
const limits = JSON.parse(await readFile(new URL("../docs/limits.json", import.meta.url)));
const calm = { wave: 0.3, wind: 5, landWind: 5, vis: 10, ceil: 10000, fog: 0 };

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
  const rough = { ...calm, wave: 2.4 };
  const l = G.scoreLanding(limits, rough);
  assert.equal(l.score, 0); assert.equal(l.limit, "wave");
  assert.equal(G.scoreOp(limits.ops.patrol, rough).score, 100);
});
test("a missing factor is reported, and missing waves give no landing score", () => {
  assert.deepEqual(G.scoreOp(limits.ops.helo, { ...calm, ceil: null }).missing, ["ceil"]);
  assert.equal(G.scoreLanding(limits, { ...calm, wave: null, wind: null }).score, null);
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
  assert.deepEqual(G.scoreLanding(limits, { ...calm, wave: 1.8, wind: 26, vis: 0.4 }).limits, ["wave", "wind", "vis"]);
});
test("barge offload is just workable at the top of sea state 3", () => {
  assert.equal(G.scoreOp(limits.ops.pier, { ...calm, wave: 1.25 }).score, 50);
});
test("amphibious vehicles can go in seas that stop the barges", () => {
  const c = { ...calm, wave: 1.7 };
  assert.ok(G.scoreOp(limits.ops.swim, c).score >= limits.workable);
  assert.equal(G.scoreOp(limits.ops.pier, c).score, 0);
});
