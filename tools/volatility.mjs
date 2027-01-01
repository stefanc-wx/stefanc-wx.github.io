// Model Volatility Index: the calculation, with no network code, so it can be tested on its own.
//
// Open-Meteo's `temperature_2m_previous_dayK` is the forecast made K x 24 hours before the valid time.
// For a date D days ahead, columns 0..D therefore all hold the newest run, and only columns D, D+1, D+2...
// are different runs. Comparing column 0 with column 1 for a day further out would always give "no change".

export const MODELS = ['gfs_global', 'ecmwf_ifs025', 'ecmwf_aifs025_single', 'ncep_aigfs025'];
// Where Open-Meteo lists each model's newest run, in the same order as MODELS
export const RUN_INFO = ['ncep_gfs013', 'ecmwf_ifs025', 'ecmwf_aifs025_single', 'ncep_aigfs025'];
export const VARIABLES = ['high', 'low'];   // daily high and low temperature
export const LEADS = [1, 2, 3, 4, 5];
export const PAST = 30;                  // days of recent forecasts that define "usual"
export const K = [1, 2, 3, 4, 5, 6, 7];
export const W_RUN = 0.65, W_SPREAD = 0.35;
export const FLOOR_RUN = 1.0, FLOOR_SPREAD = 1.0;   // deg F, so tiny changes in very steady places do not score high

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))); };

// One location's hourly response -> { days, high, low }, where high[model][k][day] is null if any hour is missing
export function dailyExtremes(hourly) {
  const days = [...new Set(hourly.time.map((t) => t.slice(0, 10)))];
  const hours = days.map(() => []);
  hourly.time.forEach((t, i) => hours[days.indexOf(t.slice(0, 10))].push(i));
  const daily = (pick) => MODELS.map((m) => K.map((k) => {
    const v = hourly[`temperature_2m_previous_day${k}_${m}`] || [];
    return hours.map((h) => { const x = h.map((i) => v[i] ?? null).filter((q) => q !== null); return x.length >= 23 ? pick(...x) : null; });   // 23 allows for the clock change in March
  }));
  return { days, high: daily(Math.max), low: daily(Math.min) };
}

// The two ingredients for one target day at one lead: run-to-run change and spread between models
export function ingredients(values, day, lead) {
  const runs = values.map((h) => [lead, lead + 1, lead + 2].map((k) => h[k - 1][day])).filter((r) => r.every((x) => x !== null));
  if (runs.length < 3) return null;
  return { run: mean(runs.map(([a, b, c]) => (Math.abs(a - b) + Math.abs(b - c)) / 2)), spread: sd(runs.map((r) => r[0])), n: runs.length };
}

export const toScore = (d) => Math.round(100 * (1 - 2 ** -d));

// What is kept for each finished day, so its forecasts never have to be downloaded again:
// { places, models, high, low }. high and low have one entry per place: [change, spread] for lead 1, then lead 2, and so on
const cut = (x) => Math.round(x * 100) / 100;
export function dayRecord(results, date) {
  const of = (what) => results.map((r) => {
    const day = r ? r.days.indexOf(date) : -1;
    return day < 0 ? null : LEADS.flatMap((lead) => { const g = ingredients(r[what], day, lead); return g ? [cut(g.run), cut(g.spread)] : [null, null]; });
  });
  return { places: results.length, models: MODELS.join(), high: of('high'), low: of('low') };
}

export const addDays = (date, n) => new Date(Date.parse(date + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
export const pastDates = (today) => Array.from({ length: PAST }, (_, i) => addDays(today, i - PAST));
// A scheduled run is needed only if there has been no update since the last update time (08:30 or 20:30 UTC) passed,
// so the backup runs do nothing when the first one worked
export function isDue(updated, now) {
  const t = Date.parse(now), slot = [-28, -16, -4, 8, 20].map((h) => Date.parse(now.slice(0, 10) + 'T00:30:00Z') + h * 3600000).filter((s) => s <= t).pop();
  return Date.parse(updated) < slot;
}
// The days to request: from the first of the last 30 that isn't saved (normally yesterday) to the last forecast day
export const datesToFetch = (today, history) => ({ start: pastDates(today).find((d) => !history[d]) || today, end: addDays(today, Math.max(...LEADS)) });
// Open-Meteo counts every 10 variables as a call, and more again for requests longer than two weeks
export const callsPerPlace = (days) => MODELS.length * K.length / 10 * Math.max(1, days / 14);

// One place's scores for the days ahead. saved: its entries from the last 30 day records
export function score(values, days, today, saved) {
  return LEADS.map((lead, n) => {
    const day = days.indexOf(addDays(today, lead)), now = day < 0 ? null : ingredients(values, day, lead);
    const before = saved.filter((s) => s && s[2 * n] !== null);
    if (!now || before.length < 20) return null;
    const times = W_RUN * now.run / Math.max(mean(before.map((s) => s[2 * n])), FLOOR_RUN)
      + W_SPREAD * now.spread / Math.max(mean(before.map((s) => s[2 * n + 1])), FLOOR_SPREAD);
    return { score: toScore(times), times };
  });
}

// Each model's successive forecasts for one date, oldest first
export const traces = (values, day, lead) => values.map((v) => K.filter((k) => k >= lead).reverse().map((k) => v[k - 1][day]));

// Turns the newest forecasts and the saved days into the file the page reads.
// results: one { days, high, low } or null per place, in the same order as points.grid then points.cities
// history: { date: day record }. cycles: the start time of each model's newest run, or null where it isn't known
export function assemble(points, results, history, today, updated, cycles = MODELS.map(() => null)) {
  const good = results.filter(Boolean);
  if (good.length < 0.9 * results.length) throw new Error(`Only ${good.length} of ${results.length} places returned data`);
  const past = pastDates(today).map((d) => history[d]).filter(Boolean);
  const both = (i) => {
    const r = results[i]; if (!r) return null;
    const s = Object.fromEntries(VARIABLES.map((what) => [what, score(r[what], r.days, today, past.map((p) => p[what][i]))]));
    return VARIABLES.every((what) => s[what].every(Boolean)) ? s : null;
  };
  const round = (x) => (x === null ? null : Math.round(x));
  const grid = points.grid.map(([, , x, y], i) => {
    const s = both(i);
    return s && { x, y, ...Object.fromEntries(VARIABLES.map((what) => [what, s[what].map((q) => q.score)])) };
  }).filter(Boolean);
  const cities = points.cities.map(([, , x, y, name], j) => {
    const i = points.grid.length + j, r = results[i], s = both(i);
    return s && { name, x, y, ...Object.fromEntries(VARIABLES.map((what) => [what, {
      score: s[what].map((q) => q.score), times: s[what].map((q) => cut(q.times)),
      runs: LEADS.map((lead) => traces(r[what], r.days.indexOf(addDays(today, lead)), lead).map((t) => t.map(round)))
    }])) };
  }).filter(Boolean);
  if (!cities.some((c) => c.name === 'Washington, DC')) throw new Error('Washington, DC is missing');
  return { updated, cycles, dates: LEADS.map((lead) => addDays(today, lead)), models: ['GFS', 'ECMWF IFS', 'ECMWF AIFS', 'AIGFS'], points: grid, cities };
}
export const toFile = (data) => '// Built by tools/update.mjs. Do not edit by hand. Weather data by Open-Meteo.com (CC BY 4.0), processed into an index.\nwindow.VOLATILITY = ' + JSON.stringify(data) + ';\n';
