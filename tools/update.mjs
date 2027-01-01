// Collects the newest forecasts from Open-Meteo and rebuilds data/volatility.js. Run with: node tools/update.mjs
// Finished days are kept in tools/history, so a normal run asks only for yesterday and the days ahead: about 900 of
// the 10,000 free calls a day, in about four minutes. It runs twice a day, and the second run has no past day to add. If days were missed, it fetches those too.
// If too much data is missing it stops and leaves every file alone.
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { MODELS, RUN_INFO, K, addDays, pastDates, datesToFetch, callsPerPlace, dailyExtremes, dayRecord, assemble, toFile } from './volatility.mjs';

// Node gives each address only a quarter of a second to connect, which is short for a server across an ocean
setDefaultAutoSelectFamilyAttemptTimeout(5000);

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

// Returns one result per place, or null if it can't be reached after a few tries
async function get(batch, tries) {
  const q = new URLSearchParams({
    latitude: batch.map((p) => p[0]), longitude: batch.map((p) => p[1]),
    hourly: K.map((k) => 'temperature_2m_previous_day' + k), models: MODELS,
    temperature_unit: 'fahrenheit', start_date: start, end_date: end, timezone: 'auto'
  });
  for (let attempt = 1; attempt <= tries; attempt++) {
    try {
      const r = await fetch('https://previous-runs-api.open-meteo.com/v1/forecast?' + q, { signal: AbortSignal.timeout(60000) });
      const j = await r.json();
      if (!r.ok || j.error) throw new Error(j.reason || r.status);
      return (Array.isArray(j) ? j : [j]).map((one) => dailyExtremes(one.hourly));
    } catch (e) {
      const why = [e.message, e.cause?.code, e.cause?.message, ...(e.cause?.errors || []).map((q) => q.message)].filter(Boolean).join(' | ');
      console.warn(`Attempt ${attempt}: ${why}`);
      if (attempt < tries) await wait(/limit/i.test(e.message) ? 65 : 4 * attempt ** 2);   // a rate limit clears after a minute
    }
  }
  return null;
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
const results = places.map(() => null), missed = [];
async function collect(first, tries) {
  const got = await get(places.slice(first, first + BATCH), tries);
  if (got) got.forEach((r, n) => { results[first + n] = r; });
  console.log(`${results.filter(Boolean).length} of ${places.length}`);
  await wait(pause);
  return Boolean(got);
}
for (let first = 0; first < places.length; first += BATCH) {
  if (!await collect(first, 4)) missed.push(first);
  if (missed.length > 5) throw new Error('Open-Meteo could not be reached too many times');
}
for (const first of missed) await collect(first, 6);         // one more round for the ones that failed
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
