// Comprueba marcadores, tablas y el paso de un partido terminado a Resultados.
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

class Element {
  constructor(tag, className = '') { this.tagName = tag; this.className = className; this.children = []; this.dataset = {}; this.attributes = {}; this.textContent = ''; this.hidden = false;
    this.classList = {toggle: (name, on) => { const set = new Set(this.className.split(' ').filter(Boolean)); on ? set.add(name) : set.delete(name); this.className = [...set].join(' '); }}; }
  append(...nodes) { for (const node of nodes) { node.parent = this; this.children.push(node); } }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  matches(selector) { return selector.startsWith('.') ? this.className.split(' ').includes(selector.slice(1)) : this.tagName === selector; }
  querySelectorAll(selector) { return this.children.flatMap((child) => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  closest(selector) { return this.matches(selector) ? this : this.parent?.closest(selector) || null; }
  setAttribute(name, value) { this.attributes[name] = value; }
  removeAttribute(name) { if (name === 'data-fixture-id') delete this.dataset.fixtureId; }
  cloneNode() { const copy = new Element(this.tagName, this.className); copy.textContent = this.textContent; copy.dataset = {...this.dataset}; copy.append(...this.children.map((child) => child.cloneNode())); return copy; }
}
const ids = {'navidad-standings-A': new Element('tbody'), 'navidad-standings-B': new Element('tbody'),
  'navidad-table-message': new Element('p'), 'navidad-resultados-nuevos': new Element('div'), 'cuadrangular-navideno': new Element('section')};
ids['cuadrangular-navideno'].dataset.termina = '2026-12-19';
const day = new Element('section', 'jornada'), row = new Element('li', 'partido');
row.dataset.fixtureId = 'partido-1';
for (let i = 0; i < 2; i++) { const team = new Element('div', 'partido-equipo'); team.append(new Element('b', 'partido-goles')); row.append(team); }
row.append(new Element('span', 'partido-estado'));
day.append(new Element('h3'), row);
const document = {hidden: false, getElementById: (id) => ids[id] || null,
  querySelectorAll: (selector) => selector === '[data-fixture-id]' ? [row] : [], createElement: (tag) => new Element(tag)};
const match = {id: 'partido-1', date: '2026-12-18', home: 'Los Gatitos', away: 'Titans F.C.', result: {homeGoals: 1, awayGoals: 1, status: 'EN_JUEGO'}};
const data = {matches: [match], groups: [{id: 'A', standings: [{equipo: 'Los Gatitos', pts: 3, pj: 1, pg: 1, pe: 0, pp: 0, gf: 2, gc: 1, dg: 1}]}, {id: 'B', standings: []}]};
let refresh, ok = true;
vm.runInNewContext(fs.readFileSync('assets/navidad-publico.js', 'utf8'),
  {document, Date, fetch: async () => ({ok, json: async () => data}), setInterval: (fn) => { refresh = fn; }});
const tick = () => new Promise(setImmediate);
(async () => {
  await tick();
  const recent = ids['navidad-resultados-nuevos'];
  assert.equal(row.querySelector('.partido-estado').textContent, 'En vivo');
  assert.equal(recent.hidden, true);
  const cells = ids['navidad-standings-A'].children[0].children;
  assert.equal(cells[1].querySelector('img').src, '../assets/equipos-navidad/gatitos.webp');
  assert.equal(cells[cells.length - 1].textContent, '3');
  match.result = {homeGoals: 2, awayGoals: 1, status: 'FINALIZADO'};
  refresh(); await tick(); refresh(); await tick();
  assert.deepEqual(row.querySelectorAll('.partido-goles').map((goal) => goal.textContent), ['2', '1']);
  assert.equal(row.querySelectorAll('.gana').length, 1);
  assert.equal(recent.hidden, false);
  assert.equal(recent.querySelectorAll('.partido').length, 1);
  ok = false; refresh(); await tick();
  assert.match(ids['navidad-table-message'].textContent, /últimos marcadores/);
  assert.equal(row.querySelectorAll('.partido-goles')[0].textContent, '2');
  console.log('Tabla, marcadores y resultados actualizados sin duplicación.');
})().catch((error) => { console.error(error); process.exit(1); });
