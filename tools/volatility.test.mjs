import test from 'node:test';
import assert from 'node:assert/strict';
import { MODELS, K, PAST, LEADS, dailyExtremes, ingredients, dayRecord, score, toScore, traces, assemble, addDays, pastDates, datesToFetch, callsPerPlace, isDue } from './volatility.mjs';

const TODAY = '2026-12-31', ALL = Array.from({ length: PAST + 6 }, (_, i) => addDays(TODAY, i - PAST));
const make = (f, days = ALL) => MODELS.map((_, m) => K.map((k) => days.map((_, d) => f(m, k, d))));
const place = (values, days = ALL) => ({ days, high: values, low: values });
const scores = (values) => score(values, ALL, TODAY, pastDates(TODAY).map((d) => dayRecord([place(values)], d).high[0]));

test('half, usual, double and triple the usual give 29, 50, 75 and 88', () => {
  assert.deepEqual([0.5, 1, 2, 3].map(toScore), [29, 50, 75, 88]);
});
test('behavior that never changes scores 50 on every day', () => {
  const steady = make((m, k) => 50 + 3 * m + (k % 2 ? 4 : 0));
  scores(steady).forEach((s) => assert.equal(s.score, 50));
});
test('a jump between the latest runs raises only the day it affects', () => {
  const h = make((m, k) => 50 + 3 * m + (k % 2 ? 4 : 0));
  h.forEach((model) => { model[2][PAST + 3] += 20; });      // day 3, newest run
  const s = scores(h);
  assert.ok(s[2].score > 75); assert.equal(s[1].score, 50); assert.equal(s[3].score, 50);
});
test('columns nearer than the lead are the same run, so they are never compared', () => {
  // For a date 4 days ahead, columns 1 to 4 repeat the newest run. Runs 4, 5 and 6 differ by 5 degrees each.
  const h = make((m, k, d) => (d === PAST + 4 ? 60 - 5 * Math.max(0, k - 4) : 50));
  assert.equal(ingredients(h, PAST + 4, 4).run, 5);
  assert.equal(traces(h, PAST + 4, 4)[0].length, 4);                  // columns 7, 6, 5 and 4
});
test('missing models are left out, and fewer than three gives no score', () => {
  const h = make(() => 50); h[3] = h[3].map((k) => k.map(() => null));
  assert.equal(ingredients(h, 0, 1).n, 3);
  h[2] = h[3];
  assert.equal(ingredients(h, 0, 1), null);
});
test('daily highs and lows need a full day of hours', () => {
  const time = []; for (let d = 1; d <= 2; d++) for (let i = 0; i < 24; i++) time.push(`2026-12-0${d}T${String(i).padStart(2, '0')}:00`);
  const hourly = { time };
  MODELS.forEach((m) => K.forEach((k) => { hourly[`temperature_2m_previous_day${k}_${m}`] = time.map((_, i) => (i > 40 ? null : i - 5)); }));
  const { days, high, low } = dailyExtremes(hourly);
  assert.deepEqual(days, ['2026-12-01', '2026-12-02']);
  assert.deepEqual(high[0][0], [18, null]);
  assert.deepEqual(low[0][0], [-5, null]);
});
test('a normal day fetches only yesterday and the days ahead', () => {
  const saved = Object.fromEntries(pastDates(TODAY).map((d) => [d, {}]));
  delete saved['2026-12-30'];
  assert.deepEqual(datesToFetch(TODAY, saved), { start: '2026-12-30', end: '2027-01-05' });
  delete saved['2026-12-27'];                               // a missed run is caught up
  assert.equal(datesToFetch(TODAY, saved).start, '2026-12-27');
  assert.equal(datesToFetch(TODAY, {}).start, '2026-12-01');
  assert.equal(callsPerPlace(7), 2.8); assert.ok(Math.abs(callsPerPlace(36) - 7.2) < 1e-9);
});
test('saved days plus the newest day give the same file as downloading everything', () => {
  const noisy = (seed) => make((m, k, d) => Math.round(500 + 90 * Math.sin(seed + m * 7.1 + k * 3.3 + d * 1.7)) / 10);
  const points = { grid: [[0, 0, 1, 1], [0, 0, 2, 2]], cities: [[0, 0, 3, 3, 'Washington, DC']] };
  const full = [1, 2, 3].map((n) => ({ days: ALL, high: noisy(n), low: noisy(n + 10) }));
  const history = Object.fromEntries(pastDates(TODAY).map((d) => [d, dayRecord(full, d)]));
  const from = ALL.indexOf('2026-12-30'), tail = (v) => v.map((m) => m.map((k) => k.slice(from)));
  const recent = full.map((r) => ({ days: ALL.slice(from), high: tail(r.high), low: tail(r.low) }));
  const daily = { ...JSON.parse(JSON.stringify(history)), '2026-12-30': dayRecord(recent, '2026-12-30') };
  assert.deepEqual(assemble(points, recent, daily, TODAY, 'now'), assemble(points, full, history, TODAY, 'now'));
  assert.equal(LEADS.length, 5);
});
test('a backup run is skipped once the update it backs up has worked', () => {
  const due = (updated, now) => isDue(`2027-01-0${updated}:00.000Z`, `2027-01-0${now}:00.000Z`);
  assert.equal(due('1T20:37', '2T08:37'), true);    // the first try of the morning
  assert.equal(due('2T08:37', '2T09:37'), false);   // it worked, so the backup has nothing to do
  assert.equal(due('1T20:37', '2T09:37'), true);    // it was dropped or failed, so the backup runs
  assert.equal(due('2T20:10', '2T20:37'), true);    // a run by hand just before doesn't count
  assert.equal(due('1T20:40', '2T02:00'), false);   // a very late backup, after midnight
  assert.equal(due('1T12:27', '2T02:00'), true);
});
