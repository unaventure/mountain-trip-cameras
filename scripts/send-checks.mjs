#!/usr/bin/env node
/** Sends the mountain check through ntfy: Thursday 7 PM (Friday to Sunday), 7 PM the night before you ride, or 5:30 AM that morning.
 *  Each mountain has one topic per choice, so a phone gets only what it asked for. data/checks.json remembers what went out. No accounts or keys. */
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build, asText, due, topicsFor, forecast } from "../check.js";
import { STALE_MIN } from "../logic.js";

const at = (p) => new URL(`../${p}`, import.meta.url), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const json = async (p, or) => { try { return JSON.parse(await readFile(at(p), "utf8")); } catch (e) { if (or !== undefined) return or; throw e; } };
/** Every message this moment calls for, or none. */
export function plan({ mountains, live, wx, t0, now = new Date(), sent = {}, cfg }) {
  const slot = due(now); if (!slot || sent[slot.key]) return { slot: null, send: [] };
  if (now - Date.parse(live?.generatedAt) > STALE_MIN * 60e3) return { slot: null, send: [] }; // the next run may have fresh data
  const send = [];
  for (const m of mountains) {
    const said = (kind) => { const c = build({ m, live, wx: wx[m.id] || null, t0, now, kind }); return { title: c.title, message: asText(c), tags: ["mountain_snow"], priority: 3, click: `${cfg.site}?m=${m.id}` }; };
    for (const { topic, kind } of topicsFor(slot, m.id, cfg.prefix)) { if (kind !== "am" && !wx[m.id]) continue; send.push({ topic, ...said(kind) }); } // an evening message is the forecast, so without one there is nothing to say
  }
  return { slot, send };
}
async function main() {
  const index = await json("mountains/index.json"), cfg = index.alerts, now = new Date();
  if (!cfg || process.env.GITHUB_REPOSITORY !== cfg.sender) return console.log("Checks are sent only from the main repo.");
  const sent = await json("data/checks.json", {}), slot = due(now); if (!slot || sent[slot.key]) return console.log("No mountain check is due.");
  const live = await json("data/live.json"), mountains = await Promise.all(index.order.map((id) => json(`mountains/${id}.json`))), t0 = Math.floor(now / 36e5) * 36e5, wx = {};
  await Promise.all(mountains.filter((m) => m.nws).map(async (m) => { for (let i = 0; i < 3; i++) try { const r = await fetch(`https://api.weather.gov/gridpoints/${m.nws.grid}`, { headers: { "User-Agent": "(mountain-trip-cameras, open source)", Accept: "application/geo+json" }, signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error(r.status); wx[m.id] = forecast((await r.json()).properties, t0); return; } catch (e) { if (i === 2) console.log(`${m.id}: no forecast (${e.message})`); else await wait(1500); } }));
  const { send } = plan({ mountains, live, wx, t0, now, sent, cfg }); if (!send.length) return console.log("Nothing to send yet.");
  let ok = 0;
  for (const body of send) {
    const r = await fetch(cfg.server, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) }).catch((e) => ({ ok: false, status: e.message }));
    if (r.ok) ok++; else console.log(`${body.topic}: not sent (${r.status})`); await wait(400); // ntfy allows a short burst, then a steady trickle
  }
  console.log(`${slot.key}: ${ok} of ${send.length} sent`);
  if (ok) await writeFile(at("data/checks.json"), JSON.stringify(Object.fromEntries(Object.entries({ ...sent, [slot.key]: new Date().toISOString() }).sort().slice(-20)), null, 1) + "\n");
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
