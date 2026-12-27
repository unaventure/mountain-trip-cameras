import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as C from "../check.js";
import { plan } from "../scripts/send-checks.mjs";

const json = async (p) => JSON.parse(await readFile(new URL(`../${p}`, import.meta.url), "utf8"));
const thu7 = new Date("2027-01-15T03:05:00Z"), sat530 = new Date("2027-01-16T13:35:00Z"), T0 = Date.parse("2027-01-15T02:00:00Z"); // Thursday Jan 14, 6 PM Pacific
const wx = (o = {}) => ({ t: Array(78).fill(28), s: Array(78).fill(0), g: Array(78).fill(12), l: Array(78).fill(2000), d: ["2027-01-14", "2027-01-15", "2027-01-16", "2027-01-17"].map((x) => [x, 30, 20, null, 0, 0]), ...o });
const live = (at, road = "No restrictions") => ({ generatedAt: at.toISOString(), travelTimes: [], mountains: { stevens: { pass: { one: { text: road }, two: { text: road }, temperatureF: 25 }, report: { liftsOpen: 9, liftsTotal: 14, mode: "live", snow: [{ h24: "8", base: "83" }] } } } });
const cfg = { prefix: "x", site: "https://example.com/" };

test("checks are due from 7 PM and 5:30 AM Pacific and never in between", () => {
  assert.deepEqual(C.due(thu7).tags, ["ride-fri-eve", "thursday-check"]);
  assert.deepEqual(C.due(sat530).tags, ["ride-sat-am"]);
  for (const t of ["2027-01-15T02:55:00Z", "2027-01-16T13:25:00Z", "2027-01-16T17:00:00Z", "2027-01-16T06:30:00Z"]) assert.equal(C.due(new Date(t)), null, t);
});
test("Thursday evening reaches Friday riders, daily readers and the weekend outlook, once each", async () => {
  const m = await json("mountains/stevens.json"), a = plan({ mountains: [m], live: live(thu7), wx: { stevens: wx() }, t0: T0, now: thu7, cfg });
  assert.deepEqual(a.send.map((s) => s.topic), ["x-stevens-fri-eve", "x-stevens-daily-eve", "x-stevens-thursday"]);
  assert.equal(plan({ mountains: [m], live: live(thu7), wx: { stevens: wx() }, t0: T0, now: thu7, cfg, sent: { [a.slot.key]: "yes" } }).send.length, 0);
});
test("every choice on the page has a topic the sender uses", () => {
  const used = new Set(); for (let d = 0; d < 7; d++) for (const h of [3, 13.6]) { const s = C.due(new Date(Date.parse("2027-01-15T00:05:00Z") + d * 864e5 + h * 36e5)); if (s) for (const t of C.topicsFor(s, "m", "x")) used.add(t.topic); }
  assert.ok(used.has(C.topicOf("m", "x", "thursday"))); for (const w of ["daily", "sun", "mon", "tue", "wed", "thu", "fri", "sat"]) for (const p of ["eve", "am"]) assert.ok(used.has(C.topicOf("m", "x", w, p)), `${w} ${p}`);
});
test("old lift data holds the message back until the next refresh", async () => {
  const m = await json("mountains/stevens.json"); assert.equal(plan({ mountains: [m], live: live(new Date(+thu7 - 3 * 36e5)), wx: { stevens: wx() }, t0: T0, now: thu7, cfg }).send.length, 0);
});
test("a mountain with no forecast gets its morning report but no evening message", async () => {
  const m = await json("mountains/stevens.json");
  assert.equal(plan({ mountains: [m], live: live(thu7), wx: {}, t0: T0, now: thu7, cfg }).send.length, 0);
  const am = plan({ mountains: [m], live: live(sat530), wx: {}, t0: T0, now: sat530, cfg }).send; assert.equal(am.length, 2); assert.match(am[0].message, /8 inches of new snow in 24 hours/);
});
test("the outlook picks the day with overnight snow, and does not invent a winner", async () => {
  const m = await json("mountains/stevens.json"), s = Array(78).fill(0); for (let i = 24; i < 38; i++) s[i] = 6;
  assert.match(C.build({ m, live: live(thu7), wx: wx({ s }), t0: T0, now: thu7, kind: "outlook" }).title, /Saturday looks best/);
  assert.match(C.build({ m, live: live(thu7), wx: wx(), t0: T0, now: thu7, kind: "outlook" }).title, /look alike/);
});
test("a closed road never reads as good to go", async () => { const m = await json("mountains/stevens.json"); assert.match(C.build({ m, live: live(sat530, "Closed"), wx: wx(), t0: T0, now: sat530, kind: "am" }).title, /stay home/); });
test("NOAA's grid turns into hours, with snow shared across its span", () => {
  const v = (validTime, value) => ({ validTime, value }), f = C.forecast({ temperature: { values: [v("2027-01-15T02:00:00+00:00/PT2H", 0)] }, snowfallAmount: { values: [v("2027-01-15T00:00:00+00:00/PT6H", 152.4)] }, maxTemperature: { values: [v("2027-01-15T15:00:00+00:00/PT13H", -1)] }, minTemperature: { values: [] } }, T0);
  assert.deepEqual(f.t.slice(0, 3), [32, 32, null]); assert.equal(Math.round(f.s[0]), 10); assert.deepEqual(f.d[0].slice(0, 2), ["2027-01-15", 30]);
});
