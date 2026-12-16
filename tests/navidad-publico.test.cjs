const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

class Element {
  constructor(tag) { this.tagName = tag; this.children = []; this.dataset = {}; this.attributes = {}; this.textContent = ''; this.className = ''; }
  append(...nodes) { for (const node of nodes) { node.parent = this; this.children.push(node); } }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  replaceChild(newNode, old) { assert.ok(old); const i = this.children.indexOf(old); assert.ok(i >= 0); this.children[i] = newNode; newNode.parent = this; }
  querySelector(selector) { return this.children.find((child) => selector.startsWith('.') ? child.className === selector.slice(1) : child.tagName === selector) || null; }
  setAttribute(name, value) { this.attributes[name] = value; }
  remove() { this.parent.children = this.parent.children.filter((x) => x !== this); }
}
const body = new Element('tbody'), bodyB = new Element('tbody'), message = new Element('p');
const row = new Element('li'); row.dataset.fixtureId = 'partido-1'; row.append(new Element('time'), new Element('span'));
const fixtures = [row];
const document = {hidden:false, getElementById(id) { return id === 'navidad-standings-A' ? body : id === 'navidad-standings-B' ? bodyB : message; },
  querySelectorAll() { return fixtures; }, createElement(tag) { return new Element(tag); }};
const data = {matches:[{id:'partido-1',home:'Los Gatitos',away:'Titans F.C.',result:{homeGoals:2,awayGoals:1,status:'FINALIZADO'}}],
 groups:[{id:'A',standings:[{equipo:'Los Gatitos',pts:3,pj:1,pg:1,pe:0,pp:0,gf:2,gc:1,dg:1}]},{id:'B',standings:[]}]};
let callback;
const context={document, fetch:async () => ({ok:true,json:async()=>data}), setInterval:(fn)=>{callback=fn}};
vm.runInNewContext(fs.readFileSync('assets/navidad-publico.js','utf8'),context);
setImmediate(async () => {
  assert.equal(body.children.length,1);
  const team = body.children[0].children[1].children[0];
  assert.equal(team.children[0].src,'../assets/equipos-navidad/gatitos.webp');
  assert.equal(team.children[1].textContent,'Los Gatitos');
  assert.equal(body.children[0].children[2].textContent,'3');
  const pair=row.children[1];
  assert.equal(pair.children[0].children[0].src,'../assets/equipos-navidad/gatitos.webp');
  assert.equal(pair.children[2].children[0].src,'../assets/equipos-navidad/titans.webp');
  assert.equal(row.querySelector('.navidad-score').textContent,'2 – 1');
  callback(); await new Promise(setImmediate);
  assert.equal(row.children.filter((x)=>x.className==='navidad-score').length,1);
  assert.equal(message.textContent,'1 partido finalizado · Tablas actualizadas');
  console.log('Tabla, escudos y marcador actualizados sin duplicación.');
});
