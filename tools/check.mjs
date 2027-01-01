// Checks the site before it is published: links, files, the index data and private details. Run with: node tools/check.mjs
import { existsSync, readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url), read = (p) => readFileSync(new URL(p, root), 'utf8');
const html = read('index.html'), problems = [];
const need = (ok, message) => { if (!ok) problems.push(message); };

// Every local file and every #section the page points to must exist, and ids must be unique
const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
ids.forEach((id, i) => need(ids.indexOf(id) === i, `The id "${id}" is used twice`));
for (const [, link] of html.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
  if (/^(https:|mailto:)/.test(link)) continue;
  if (link.startsWith('#')) need(ids.includes(link.slice(1)), `Nothing on the page has the id for ${link}`);
  else need(existsSync(new URL(link, root)), `Missing file: ${link}`);
}
for (const [, id] of html.matchAll(/aria-controls="([^"]+)"/g)) need(ids.includes(id), `Missing section: ${id}`);
need(!/[\w.+-]+@[\w-]+\.\w+/.test(html), 'index.html contains an email address');

// The index data must be complete enough to draw
const text = read('data/volatility.js'), data = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
const good = (scores) => scores?.length === 5 && scores.every((s) => s >= 0 && s <= 100);
need(data.dates.length === 5 && data.models.length === 5, 'The index needs five dates and five models');
need(!Number.isNaN(Date.parse(data.updated)), 'The index has no update time');
need(data.points.length >= 200, `Only ${data.points.length} map points`);
need(data.cities.length >= 60 && data.cities.some((c) => c.name === 'Washington, DC'), 'Cities are missing');
need(data.points.every((p) => good(p.high) && good(p.low)) && data.cities.every((c) => good(c.high.score) && good(c.low.score)), 'Some scores are missing or out of range');

if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
console.log(`OK: ${ids.length} ids, ${data.points.length} map points, ${data.cities.length} cities, updated ${data.updated}`);
