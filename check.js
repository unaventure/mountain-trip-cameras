// The mountain check: what one message says. Pure, so the page preview and the phone message always say the same thing.
import { verdict, newSnow, baseDepth, liftState, worstRestriction, pacific, PT } from "./logic.js";
export const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"], LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const iso = (p) => `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
const plus = (s, n) => new Date(Date.parse(`${s}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10), dow = (s) => new Date(`${s}T12:00:00Z`).getUTCDay();
export const pacificHour = (now) => { const [h, m] = now.toLocaleTimeString("en-GB", { timeZone: PT, hour: "2-digit", minute: "2-digit" }).split(":").map(Number); return h + m / 60; };

/** Which messages are due. Evenings go out from 7 PM, mornings from 5:30 AM. A late run still sends, up to three hours on. */
export function due(now) {
  const h = pacificHour(now), today = iso(pacific(now));
  if (h >= 19 && h < 22) return { part: "eve", key: `${today}-eve`, date: plus(today, 1), tags: [`ride-${DAYS[dow(plus(today, 1))]}-eve`, ...(dow(today) === 4 ? ["thursday-check"] : [])] };
  if (h >= 5.5 && h < 8.5) return { part: "am", key: `${today}-am`, date: today, tags: [`ride-${DAYS[dow(today)]}-am`] };
  return null;
}
const inches = (n) => (n < 0.5 ? "no new snow" : n < 1.5 ? "about 1 inch of new snow" : `about ${Math.round(n)} inches of new snow`);
/** One day's forecast at the mountain, from the hourly part when it reaches that far. `snow` is what falls from 4 PM the day before to 9 AM: what you ride. */
export function dayAt(wx, t0, date) {
  const d = wx?.d?.find((x) => x[0] === date); if (!d) return null; const o = { date, hi: d[1], lo: d[2], pop: d[3], all: d[4], rain: d[5], snow: null, gust: null, base: null };
  const row = (from, to, f) => { let any = false; for (let i = 0; i < wx.t.length; i++) { const p = new Date(t0 + i * 36e5), h = pacificHour(p), day = iso(pacific(p)), k = day === date ? h : day === plus(date, -1) ? h - 24 : null; if (k == null || k < from || k >= to || wx.t[i] == null) continue; any = k >= to - 1.01 || any; f(i); } return any; };
  let s = 0; if (row(-8, 9, (i) => (s += (wx.s?.[i] || 0) / 10))) o.snow = s;
  let g = 0; if (row(9, 16, (i) => (g = Math.max(g, wx.g[i] || 0)))) o.gust = g;
  const l = []; row(9, 16, (i) => wx.l?.[i] != null && l.push(wx.l[i] * 10)); if (l.length) o.level = l.reduce((a, b) => a + b) / l.length; return o;
}
function sayDay(o) {
  if (!o) return "No forecast yet."; const wet = o.rain > 0.1 && o.hi > 35 && !(o.snow > 1);
  const sky = wet ? "rain is possible" : o.snow != null ? inches(o.snow) + " by morning" : `${inches(o.all)} over the day`;
  return `High ${o.hi}°F, ${sky}${o.gust >= 35 ? `, gusts to ${o.gust} mph` : ""}.`;
}
/** Higher is a better day to ride: fresh snow helps, wind, rain and deep cold hurt. */
export const score = (o) => (o ? Math.min(12, o.snow ?? o.all * 0.6) * 1.2 - Math.max(0, (o.gust ?? 15) - 25) * 0.25 - (o.hi > 36 ? (o.hi - 36) * 0.8 : 0) - (o.hi < 12 ? 2 : 0) - (o.rain > 0.15 && o.hi > 35 ? 4 : 0) : -99);

/**
 * m: the mountain, live: lift, road and snow data, wx: its forecast (or null), t0: first hour of the forecast.
 * kind: "outlook" (Thursday, for Friday to Sunday), "eve" (for tomorrow) or "am" (for today).
 */
export function build({ m, live, wx, t0, now, kind }) {
  const d = live?.mountains?.[m.id] || {}, today = iso(pacific(now)), v = verdict(m, live, now), snow = newSnow(d.report, now), base = baseDepth(d.report), r = worstRestriction(d.pass), lifts = liftState(d.report, now);
  const road = !d.pass ? `No state report for ${m.road.label}. Check before you drive.` : { closed: `${m.road.label} is closed or travel is not advised.`, "chains-all": `Chains required on every vehicle on ${m.road.label}.`, chains: `Chains required on ${m.road.label}, except all-wheel drive. Carry them anyway.`, traction: `Traction tires required on ${m.road.label}.`, advised: `Traction tires advised on ${m.road.label}.`, heavy: `Chains only for heavy trucks on ${m.road.label}.`, none: `No tire rules on ${m.road.label}.` }[r.level] || `No restriction posted on ${m.road.label}.`;
  const stale = v.cls === "stale";
  if (kind === "outlook") {
    const list = [1, 2, 3].map((n) => dayAt(wx, t0, plus(today, n))), good = list.filter(Boolean), best = good.length ? good.reduce((a, b) => (score(b) > score(a) + 0.5 ? b : a)) : null;
    const flat = good.length > 1 && Math.max(...good.map(score)) - Math.min(...good.map(score)) < 1;
    return { title: !best ? `${m.resort}: forecast missing` : flat ? `${m.resort}: all three days look alike` : `${m.resort}: ${LONG[dow(best.date)]} looks best`, best: flat ? null : best?.date ?? null, days: list.map((o, i) => ({ date: plus(today, i + 1), name: LONG[dow(plus(today, i + 1))], text: sayDay(o), ...o })), lines: [`Tonight: ${road}`, base ? `Base depth: ${base.min === base.max ? base.max : `${base.min} to ${base.max}`} inches.` : null].filter(Boolean), stale };
  }
  const target = kind === "am" ? today : plus(today, 1), o = dayAt(wx, t0, target), lines = [];
  if (kind === "am") { if (snow != null) lines.push(snow > 0 ? `${+snow.toFixed(1)} inches of new snow in 24 hours.` : "No new snow in 24 hours."); lines.push(road); lines.push(lifts.kind === "open" ? `${lifts.text}.` : lifts.kind === "none" ? `${lifts.text}. Check with the resort before you drive.` : "Lifts have not reported yet this morning."); if (o) lines.push(`High ${o.hi}°F${o.gust >= 25 ? `, gusts to ${o.gust} mph` : ""}.`); }
  else { if (o) lines.push(sayDay(o)); lines.push(`Tonight: ${road}`); if (o?.gust >= 40) lines.push("Wind that strong can stop chairlifts."); else if (o && o.hi <= 15) lines.push("Dress for real cold."); }
  if (d.nwac?.level >= 4) lines.push(`Avalanche danger is ${d.nwac.danger} in the backcountry.`);
  const word = kind === "am" ? { go: "looks good to go", caution: "go prepared", nogo: "stay home for now", stale: "check before you go" }[v.cls] : !o ? "forecast missing" : (o.snow ?? 0) >= 4 && (o.gust ?? 0) < 40 ? "fresh snow tomorrow" : (o.gust ?? 0) >= 45 ? "windy tomorrow" : o.hi > 36 && o.rain > 0.1 ? "wet tomorrow" : "tomorrow at a glance";
  return { title: `${m.resort}: ${word}`, lines, stale, date: target };
}
/** The same message as plain text, for a phone. */
export const asText = (c) => [...(c.days ? c.days.map((d) => `${d.name}: ${d.text}`) : []), ...c.lines, ...(c.stale ? ["Some of this is more than 90 minutes old."] : [])].join("\n");
/** The ntfy topics one moment serves: people who ride that day, people who want every day, and on Thursday evening the outlook. */
export function topicsFor(slot, id, prefix) {
  const d = DAYS[dow(slot.date)], p = `${prefix}-${id}`;
  return [{ topic: `${p}-${d}-${slot.part}`, kind: slot.part }, { topic: `${p}-daily-${slot.part}`, kind: slot.part }, ...(slot.tags.includes("thursday-check") ? [{ topic: `${p}-thursday`, kind: "outlook" }] : [])];
}
/** The one topic for a reader's choice. */
export const topicOf = (id, prefix, when, part) => (when === "thursday" ? `${prefix}-${id}-thursday` : `${prefix}-${id}-${when}-${part}`);

const HOURS = 78, F = (c) => Math.round(c * 1.8 + 32), dur = (s) => { const m = /P(?:(\d+)D)?(?:T(?:(\d+)H)?)?/.exec(s); return (+m[1] || 0) * 24 + (+m[2] || 0) || 1; };
const day = (ms) => iso(pacific(new Date(ms)));

/** NOAA's grid forecast as hourly rows from t0, plus daily highs and lows. Units: °F, mph, tenths of an inch of snow an hour. */
export function forecast(p, t0) {
  const spans = (f) => (f?.values || []).filter((v) => v.value != null).map((v) => { const [s, d] = v.validTime.split("/"); return [Date.parse(s), dur(d), v.value]; });
  const row = (f, fn, total) => { const out = Array(HOURS).fill(null); for (const [s, h, v] of spans(f)) { const a = Math.round((s - t0) / 36e5); for (let i = Math.max(0, a); i < Math.min(HOURS, a + h); i++) out[i] = fn(total ? v / h : v); } return out; };
  const by = (f) => { const o = {}; for (const [s, h, v] of spans(f)) o[day(s + h * 18e5)] ??= F(v); return o; }, sum = (f) => { const o = {}; for (const [s, h, v] of spans(f)) for (let i = 0; i < h; i++) { const q = day(s + i * 36e5); o[q] = (o[q] || 0) + v / h / 25.4; } return o; };
  const hi = by(p.maxTemperature), lo = by(p.minTemperature), snow = sum(p.snowfallAmount), rain = sum(p.quantitativePrecipitation);
  return { t: row(p.temperature, F), g: row(p.windGust, (x) => Math.round(x / 1.609)), s: row(p.snowfallAmount, (x) => x / 2.54, true), l: row(p.snowLevel, (x) => x * 0.328084), d: Object.keys(hi).sort().map((q) => [q, hi[q], lo[q] ?? null, null, +(snow[q] || 0).toFixed(1), +(rain[q] || 0).toFixed(2)]) };
}
