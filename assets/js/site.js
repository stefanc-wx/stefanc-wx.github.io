// Light and dark switch, skills that light up related work, and publication filters.
(function () {
  const root = document.documentElement, theme = document.getElementById('theme');
  const label = () => theme.setAttribute('aria-label', root.dataset.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
  theme.addEventListener('click', () => {
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('theme', root.dataset.theme); } catch (e) {}
    label();
  });
  label();

  // Each project, role and publication lists its skills in data-tags. Edit those in index.html to change what lights up.
  const tagged = [...document.querySelectorAll('[data-tags]')], rows = [...document.querySelectorAll('.skill-row')];
  const has = (el, skill) => el.dataset.tags.split(' ').includes(skill);
  const plural = (n, one) => n + ' ' + one + (n === 1 ? '' : 's');
  const links = (sel, skill) => tagged.filter((el) => el.matches(sel) && has(el, skill)).map((el) => [el.dataset.label, '#' + el.id]);
  const published = (skill) => [['paper', 'journal paper'], ['patent', 'patent'], ['article', 'article'], ['talk', 'talk']]
    .map(([type, name]) => [tagged.filter((el) => el.dataset.type === type && has(el, skill)).length, name])
    .filter(([n]) => n).map(([n, name]) => [plural(n, name), '#publications']);

  rows.forEach((row) => {
    const skill = row.dataset.skill, proof = document.getElementById('proof-' + skill);
    [['Projects', links('article', skill)], ['Roles', links('li:not(.pub)', skill)], ['Published', published(skill)]].forEach(([name, items]) => {
      if (!items.length) return;
      const group = document.createElement('div'), title = document.createElement('span');
      title.textContent = name; group.append(title);
      items.forEach(([text, href]) => { const a = document.createElement('a'); a.href = href; a.textContent = text; group.append(a); });
      proof.append(group);
    });
    row.addEventListener('click', () => choose(row.getAttribute('aria-expanded') === 'true' ? '' : skill));
  });
  function choose(skill) {
    rows.forEach((row) => {
      const on = row.dataset.skill === skill;
      row.setAttribute('aria-expanded', on);
      document.getElementById('proof-' + row.dataset.skill).hidden = !on;
      if (on) document.querySelectorAll('.active-skill strong').forEach((el) => { el.textContent = row.querySelector('.skill-name').textContent; });
    });
    tagged.forEach((el) => el.classList.toggle('dim', !!skill && !has(el, skill)));
    document.querySelectorAll('.active-skill').forEach((el) => { el.hidden = !skill; });
  }
  document.querySelectorAll('.clear-skill').forEach((b) => b.addEventListener('click', () => choose('')));

  const filters = [...document.querySelectorAll('[data-filter]')], pubs = [...document.querySelectorAll('.pub')];
  filters.forEach((b) => b.addEventListener('click', () => {
    filters.forEach((q) => q.setAttribute('aria-pressed', q === b));
    pubs.forEach((p) => { p.hidden = b.dataset.filter !== 'all' && p.dataset.type !== b.dataset.filter; });
  }));
})();
