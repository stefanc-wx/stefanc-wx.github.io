// Collects the newest forecasts from Open-Meteo and rebuilds data/volatility.js. Run with: node tools/update.mjs
// Finished days are kept in tools/history, so a normal run asks only for yesterday and the days ahead: about 900 of
// the 10,000 free calls a day, in about four minutes. It runs twice a day, and the second run has no past day to add. If days were missed, it fetches those too.
// If too much data is missing it stops and leaves every file alone.
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { MODELS, RUN_INFO, K, addDays, pastDates, datesToFetch, callsPerPlace, dailyExtremes, dayRecord, assemble, toFile } from './volatility.mjs';

const here = (p) => new URL(p, import.meta.url);
const points = JSON.parse(readFileSync(here('./points.json')));
const places = [...points.grid, ...points.cities];
const wait = (s) => new Promise((r) => setTimeout(r, s * 1000));
const BATCH = 15;

// One date for the whole map: the West Coast's, which is the last to change, so yesterday is over everywhere
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
mkdirSync(here('./history/'), { recursive: true });
const file = (date) => here(`./history/${date}.json`);
const history = {};
for (const date of pastDates(today)) {
  if (!existsSync(file(date))) continue;
  const saved = JSON.parse(readFileSync(file(date)));
  if (saved.places === places.length && saved.models === MODELS.join()) history[date] = saved;
}
const { start, end } = datesToFetch(today, history);
const length = Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1;
const pause = Math.ceil(60 * BATCH * callsPerPlace(length) / 540);      // stay under 600 calls a minute
console.log(`${Object.keys(history).length} of 30 past days are saved. Fetching ${start} to ${end}, about ${Math.round(places.length * callsPerPlace(length))} calls.`);

async function get(batch) {
  const q = new URLSearchParams({
    latitude: batch.map((p) => p[0]), longitude: batch.map((p) => p[1]),
    hourly: K.map((k) => 'temperature_2m_previous_day' + k), models: MODELS,
    temperature_unit: 'fahrenheit', start_date: start, end_date: end, timezone: 'auto'
  });
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const r = await fetch('https://previous-runs-api.open-meteo.com/v1/forecast?' + q, { signal: AbortSignal.timeout(60000) });
      const j = await r.json();
      if (!r.ok || j.error) throw new Error(j.reason || r.status);
      return (Array.isArray(j) ? j : [j]).map((one) => dailyExtremes(one.hourly));
    } catch (e) { console.warn(`Attempt ${attempt}: ${e.message}`); await wait(30 * attempt); }
  }
  return batch.map(() => null);
}

// The start time of each model's newest run, such as 2026-12-31T00:00:00.000Z
const cycles = () => Promise.all(RUN_INFO.map(async (name) => {
  try {
    const r = await fetch(`https://api.open-meteo.com/data/${name}/static/meta.json`, { signal: AbortSignal.timeout(20000) });
    const run = new Date((await r.json()).last_run_initialisation_time * 1000);
    return Date.now() - run < 3 * 86400000 ? run.toISOString() : null;   // an old date means the listing has moved
  } catch { return null; }
}));

const updated = new Date().toISOString(), before = await cycles();
const results = [];
for (let i = 0; i < places.length; i += BATCH) {
  results.push(...await get(places.slice(i, i + BATCH)));
  console.log(`${results.length} of ${places.length}`);
  if (results.length < places.length) await wait(pause);
}
// If a new run arrived while this was collecting, that model's cycle is uncertain, so leave it blank
const after = await cycles();
const used = before.map((c, i) => (c === after[i] ? c : null));
console.log('Cycles:', used.join(', '));
const fresh = pastDates(today).filter((d) => !history[d]);
for (const date of fresh) history[date] = dayRecord(results, date);
const page = toFile(assemble(points, results, history, today, updated, used));   // stops here if too much is missing

for (const date of fresh) writeFileSync(file(date), JSON.stringify(history[date]) + '\n');
for (const name of readdirSync(here('./history/'))) if (name < addDays(today, -30)) unlinkSync(here('./history/' + name));
writeFileSync(here('../data/volatility.js'), page);
console.log(`Saved ${fresh.length} new past day${fresh.length === 1 ? '' : 's'} and wrote data/volatility.js`);
