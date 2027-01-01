// Draws the Model Volatility Index: the shaded map, the city lookup and the model lines.
// The numbers come from data/volatility.js, which a scheduled job rebuilds. Visitors' browsers never call Open-Meteo.
(function () {
  const D = window.VOLATILITY, S = window.MAP_SHAPES, box = document.getElementById('index');
  if (!D || !S) { box.classList.add('no-data'); return; }
  const $ = (id) => document.getElementById(id);
  const map = $('map'), panel = $('panel'), city = $('city'), list = $('city-list'), slider = $('day');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const HOME = 'Washington, DC';
  const outline = new Path2D(S.outline), states = new Path2D(S.states);

  // Shading: a smooth average of nearby points, worked out once for each forecast day, for highs and for lows
  const GW = 151, GH = 94, REACH = 34;
  const points = { high: [], low: [] };
  for (const what in points) points[what] = D.points.map((p) => [p.x, p.y, ...p[what]]).concat(D.cities.map((c) => [c.x, c.y, ...c[what].score]));
  const layers = {};
  const layer = (what, day) => layers[what + day] || (layers[what + day] = (() => {
    const out = new Float32Array(GW * GH), near = 9 * REACH * REACH;
    for (let j = 0, k = 0; j < GH; j++) for (let i = 0; i < GW; i++, k++) {
      const x = 39 + i * 6, y = -3 + j * 6; let top = 0, sum = 1e-9;
      for (const p of points[what]) {
        const v = p[1 + day]; if (v === null) continue;
        const d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d > near) continue;
        const w = Math.exp(-d / (2 * REACH * REACH)); top += w * v; sum += w;
      }
      out[k] = top / sum;
    }
    return out;
  })());
  const RAMP = {
    light: [[238, 244, 247], [186, 211, 232], [98, 140, 212], [146, 78, 166], [204, 44, 48]],
    dark: [[24, 45, 58], [36, 80, 118], [78, 128, 208], [186, 112, 190], [255, 128, 116]]
  };
  const LOW = 30, HIGH = 80;      // scores at the two ends of the color scale
  const shade = document.createElement('canvas'); shade.width = GW; shade.height = GH;

  const state = { city: null, what: 'high', day: 4, shown: 4, view: [0, 0, 1], open: false, active: 0, matches: [] };

  function paintShade(ramp) {
    const a = layer(state.what, Math.floor(state.shown)), b = layer(state.what, Math.ceil(state.shown)), f = state.shown % 1;
    const g = shade.getContext('2d'), im = g.createImageData(GW, GH);
    for (let k = 0; k < a.length; k++) {
      const v = Math.max(0, Math.min(1, (a[k] + (b[k] - a[k]) * f - LOW) / (HIGH - LOW))) * (ramp.length - 1);
      const n = Math.min(ramp.length - 2, Math.floor(v)), t = v - n;
      for (let q = 0; q < 3; q++) im.data[k * 4 + q] = ramp[n][q] + (ramp[n + 1][q] - ramp[n][q]) * t;
      im.data[k * 4 + 3] = 255;
    }
    g.putImageData(im, 0, 0);
  }

  function draw() {
    const W = map.clientWidth, small = W < 560;
    if (!W) return;
    const mapRoom = small ? Math.round(W * 0.6) + 14 : map.clientHeight - panel.offsetHeight - 34;
    if (small) box.style.setProperty('--map-height', mapRoom + 'px');
    const H = map.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
    if (map.width !== Math.round(W * dpr) || map.height !== Math.round(H * dpr)) { map.width = Math.round(W * dpr); map.height = Math.round(H * dpr); }
    const c = map.getContext('2d'), css = getComputedStyle(document.documentElement), col = (n) => css.getPropertyValue('--' + n).trim();
    const ramp = RAMP[document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'];
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    const s = Math.min(W * (small ? 0.94 : 0.9) / 902, (mapRoom - 24) / 562);
    const ox = (W - 902 * s) / 2 - 39 * s, oy = 14 + Math.max(0, (mapRoom - 24 - 562 * s) / 2);
    state.view = [ox, oy, s];
    paintShade(ramp);
    c.save(); c.translate(ox, oy); c.scale(s, s); c.lineJoin = 'round'; c.strokeStyle = col('coast');
    c.save(); c.clip(outline, 'evenodd'); c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'; c.drawImage(shade, 36, -6, 906, 564);
    c.globalAlpha = 0.5; c.lineWidth = (small ? 0.6 : 0.9) / s; c.stroke(states); c.restore();
    c.lineWidth = 1.4 / s; c.stroke(outline); c.restore();
    // Color key, under the Southwest coast
    const lw = small ? 74 : 120, lx = ox + 39 * s, ly = oy + 548 * s, g = c.createLinearGradient(lx, 0, lx + lw, 0);
    ramp.forEach((q, i) => g.addColorStop(i / (ramp.length - 1), 'rgb(' + q + ')'));
    c.fillStyle = g; c.fillRect(lx, ly - 10, lw, 10);
    c.font = '500 ' + (small ? 12 : 14) + 'px Archivo, Arial, sans-serif'; c.fillStyle = col('faint');
    c.textAlign = 'left'; c.fillText('Agree', lx, ly - 17);
    c.textAlign = 'right'; c.fillText('Disagree', lx + lw + (small ? 20 : 0), ly - 17);
    // Selected city
    const x = ox + state.city.x * s, y = oy + state.city.y * s, name = state.city.name.split(',')[0];
    c.fillStyle = col('ink'); c.strokeStyle = col('card'); c.lineWidth = 3; c.beginPath(); c.arc(x, y, 7, 0, 7); c.stroke(); c.fill();
    c.font = '640 ' + (small ? 14 : 17) + 'px Archivo, Arial, sans-serif';
    const tw = c.measureText(name).width, tight = x + tw + 34 > W;      // no room beside it: sit below, against the edge
    const bx = tight ? Math.min(x - 8, W - tw - 22) : x + 14, by = tight ? y + 12 : y - 14;
    c.beginPath(); c.roundRect(bx, by, tw + 16, 28, 4); c.fill();
    c.fillStyle = col('bg'); c.textAlign = 'left'; c.fillText(name, bx + 8, by + 20);
  }

  let frame = 0;
  function glide() {
    frame = 0;
    const gap = state.day - state.shown;
    state.shown = calm.matches || Math.abs(gap) < 0.01 ? state.day : state.shown + gap * 0.18;
    draw();
    if (state.shown !== state.day) frame = requestAnimationFrame(glide);
  }
  const redraw = () => { if (!frame) frame = requestAnimationFrame(glide); };

  const dayName = (d, long) => new Date(D.dates[d - 1] + 'T12:00:00').toLocaleDateString('en-US', long ? { weekday: 'long', month: 'long', day: 'numeric' } : { weekday: 'short', month: 'short', day: 'numeric' });
  const verdict = (s) => s < 40 ? 'Models agree' : s < 56 ? 'Typical disagreement' : s < 70 ? 'Above-normal disagreement' : 'Strong disagreement';
  const compare = (t) => t < 0.9 ? 'About ' + Math.max(0.1, t).toFixed(1) + '\u00d7 the usual' : t < 1.1 ? 'About the usual amount' : 'About ' + t.toFixed(1) + '\u00d7 the usual';

  function read() {
    const c = state.city, v = c[state.what], d = state.day - 1;
    $('day-name').textContent = dayName(state.day);
    slider.setAttribute('aria-valuetext', dayName(state.day, true));
    $('score').textContent = v.score[d];
    $('verdict').textContent = verdict(v.score[d]);
    $('times').textContent = compare(v.times[d]);
    // Each model's forecast for this date, as its daily runs came in
    const runs = v.runs[d], n = runs[0].length, all = runs.flat().filter((v) => v !== null);
    const lo = Math.min(...all), hi = Math.max(...all), mid = (lo + hi) / 2, span = Math.max(hi - lo, 8);
    const svg = $('traces'), w = svg.clientWidth || 320, L = 34, X = (i) => L + 6 + i * (w - L - 14) / (n - 1), Y = (v) => 38 - (v - mid) / span * 60;
    const text = (x, y, t, a) => `<text x="${x}" y="${y}" text-anchor="${a}">${t}</text>`;
    svg.innerHTML = `<line x1="${L}" x2="${w}" y1="${Y(hi)}" y2="${Y(hi)}"/><line x1="${L}" x2="${w}" y1="${Y(lo)}" y2="${Y(lo)}"/>`
      + text(L - 6, Y(hi) + 4, hi + '\u00b0', 'end') + (hi - lo > 1 ? text(L - 6, Y(lo) + 4, lo + '\u00b0', 'end') : '')
      + text(X(0), 89, n - 1 + ' days ago', 'start') + text(X(n - 1), 89, 'Latest run', 'end')
      + runs.map((r, m) => `<path style="stroke:var(--m${m})" d="${r.map((v, i) => (v === null ? '' : (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1))).join('')}"/>`).join('');
    svg.setAttribute('aria-label', 'Forecast ' + state.what + ' for ' + dayName(state.day, true) + ' in ' + c.name + ' from each model over its last ' + n + ' daily runs');
    $('models').innerHTML = D.models.map((name, m) => `<li><i style="background:var(--m${m})"></i>${name} <b>${runs[m][n - 1] === null ? 'n/a' : runs[m][n - 1] + '\u00b0'}</b></li>`).join('');
  }

  function pick(c) { state.city = c; city.value = c.name; close(); read(); redraw(); }
  function close() { state.open = false; list.hidden = true; city.setAttribute('aria-expanded', 'false'); city.removeAttribute('aria-activedescendant'); }
  function show(text) {
    const k = text.trim().toLowerCase(), names = D.cities, starts = names.filter((c) => c.name.toLowerCase().startsWith(k));
    state.matches = (k ? starts.concat(names.filter((c) => !starts.includes(c) && c.name.toLowerCase().includes(k))) : names).slice(0, 5);
    state.open = true; list.hidden = false; city.setAttribute('aria-expanded', 'true');
    list.replaceChildren(...(state.matches.length ? state.matches.map((c, i) => {
      const li = document.createElement('li'); li.id = 'city-' + i; li.role = 'option'; li.textContent = c.name;
      li.setAttribute('aria-selected', i === state.active);
      li.addEventListener('pointerdown', (e) => { e.preventDefault(); pick(c); });
      return li;
    }) : [Object.assign(document.createElement('li'), { className: 'none', textContent: 'No match. Try a larger city nearby.' })]));
    if (state.matches.length) city.setAttribute('aria-activedescendant', 'city-' + state.active); else city.removeAttribute('aria-activedescendant');
  }
  city.addEventListener('focus', () => city.select());
  city.addEventListener('input', () => { state.active = 0; show(city.value); });
  city.addEventListener('blur', () => { close(); city.value = state.city.name; });
  city.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!state.open) { state.active = 0; show(''); return; }
      const n = state.matches.length; if (!n) return;
      state.active = (state.active + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
      [...list.children].forEach((li, i) => li.setAttribute('aria-selected', i === state.active));
      city.setAttribute('aria-activedescendant', 'city-' + state.active);
    } else if (e.key === 'Enter' && state.open && state.matches.length) { e.preventDefault(); pick(state.matches[state.active]); }
    else if (e.key === 'Escape') { close(); city.value = state.city.name; }
  });
  const which = [...document.querySelectorAll('[data-what]')];
  which.forEach((b) => b.addEventListener('click', () => {
    state.what = b.dataset.what;
    which.forEach((q) => q.setAttribute('aria-pressed', q === b));
    read(); redraw();
  }));
  slider.addEventListener('input', () => { state.day = +slider.value; read(); redraw(); });
  map.addEventListener('click', (e) => {
    const b = map.getBoundingClientRect(), [ox, oy, s] = state.view, x = (e.clientX - b.left - ox) / s, y = (e.clientY - b.top - oy) / s;
    const far = (c) => Math.hypot(c.x - x, c.y - y), c = D.cities.reduce((a, q) => (far(q) < far(a) ? q : a));
    if (far(c) < 130) pick(c);
  });

  state.city = D.cities.find((c) => c.name === HOME) || D.cities[0];
  // Open on the day with the most disagreement on the high for the home city. To always open on day 4, use: state.day = 4;
  state.day = state.city.high.score.indexOf(Math.max(...state.city.high.score)) + 1;
  state.shown = state.day; slider.value = state.day; city.value = state.city.name;
  // Model cycles in Z time, and the update time in the visitor's time zone and in Z
  const z = (t) => t.slice(11, 13) + 'Z', utcDay = (t) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const cycles = D.cycles || [], known = cycles.filter(Boolean);
  if (known.length) {
    const groups = [...new Set(known)].sort().reverse().map((t) => [t, D.models.filter((_, m) => cycles[m] === t)]);
    $('cycles').textContent = 'Model cycle' + (groups.length > 1 ? 's' : '') + ': ' + groups.map(([t, names]) => z(t) + ' ' + utcDay(t) + (names.length === D.models.length ? ' (all five models)' : ' (' + names.join(', ') + ')')).join('; ');
  }
  $('updated').textContent = 'Updated ' + new Date(D.updated).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }) + ' (' + D.updated.slice(11, 16) + 'Z)';
  read(); draw();
  new ResizeObserver(() => { read(); redraw(); }).observe(box);
  new MutationObserver(redraw).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  if (document.fonts) document.fonts.ready.then(redraw);
})();
