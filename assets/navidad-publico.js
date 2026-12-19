/* Marcadores y posiciones del Cuadrangular Navideño. La programación está en el HTML. */
(() => {
  const bodies = new Map(['A', 'B'].map((id) => [id, document.getElementById(`navidad-standings-${id}`)]));
  const message = document.getElementById('navidad-table-message');
  const recent = document.getElementById('navidad-resultados-nuevos');
  if ([...bodies.values()].some((body) => !body) || !message) return;
  const fixtures = new Map([...document.querySelectorAll('[data-fixture-id]')].map((row) => [row.dataset.fixtureId, row]));
  const logos = {'La Última y Nos Vamos':'la-ultima', 'Los Primates':'primates',
    'Súper Campeones':'campeones', 'Titans F.C.':'titans', 'Los Ñaños':'nanos',
    'Garra Charrúa':'charrua', 'Los Gatitos':'gatitos', 'Los Mejores Hombres del Mundo':'mejores'};
  const firstRound = new Set(['2026-12-11', '2026-12-12']);
  const el = (tag, value, name) => {
    const node = document.createElement(tag);
    if (value !== undefined) node.textContent = value;
    if (name) node.className = name;
    return node;
  };
  let loaded = false;

  // Fecha de Ecuador, sin depender de la zona horaria del teléfono.
  const today = () => new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
  const updateDates = () => {
    const section = document.getElementById('cuadrangular-navideno');
    const finished = Boolean(section) && today() > section.dataset.termina;
    document.querySelectorAll('[data-navidad-estado]').forEach((node) => { node.textContent = finished ? 'Finalizado' : 'En juego'; });
    // Finales que ya se jugaron pero cuyo resultado aún no está en el sistema.
    document.querySelectorAll('.partido-definicion').forEach((row) => {
      const start = new Date(row.querySelector('time').dateTime).getTime();
      if (Date.now() > start + 3600000) row.querySelector('span').textContent = 'Resultado por publicar';
    });
    document.querySelectorAll('.jornada[data-dia]').forEach((day) => {
      if (day.dataset.dia === today()) day.dataset.hoy = 'Hoy';
      else delete day.dataset.hoy;
    });
  };

  const standings = (group) => {
    const body = bodies.get(group.id);
    if (!body) return;
    body.replaceChildren(...group.standings.map((team, index) => {
      const tr = el('tr');
      tr.append(el('td', String(index + 1)));
      const nameCell = el('th');
      nameCell.setAttribute('scope', 'row');
      const nameWrap = el('span', undefined, 'posiciones-equipo');
      if (logos[team.equipo]) {
        const img = el('img'); img.src = `../assets/equipos-navidad/${logos[team.equipo]}.webp`;
        img.alt = ''; img.width = 30; img.height = 30;
        nameWrap.append(img);
      }
      nameWrap.append(el('span', team.equipo)); nameCell.append(nameWrap); tr.append(nameCell);
      [[team.pj], [team.pg, 'extra'], [team.pe, 'extra'], [team.pp, 'extra'], [team.gf, 'extra'], [team.gc, 'extra'],
        [team.dg > 0 ? `+${team.dg}` : team.dg], [team.pts, 'puntos']].forEach(([value, name]) => tr.append(el('td', String(value), name)));
      return tr;
    }));
  };

  const score = (row, match) => {
    const {result} = match;
    const live = result?.status === 'EN_JUEGO';
    const final = result?.status === 'FINALIZADO';
    row.classList.toggle('en-vivo', live);
    const goals = result ? [result.homeGoals, result.awayGoals] : ['', ''];
    [...row.querySelectorAll('.partido-equipo')].forEach((team, i) => {
      team.querySelector('.partido-goles').textContent = String(goals[i]);
      team.classList.toggle('gana', final && goals[i] > goals[1 - i]);
    });
    row.querySelector('.partido-estado').textContent = final ? 'Finalizado' : live ? 'En vivo' : 'Por jugar';
  };

  // Los partidos de la segunda jornada aparecen en Resultados al terminar.
  const showRecent = (matches) => {
    if (!recent) return;
    const days = new Map();
    for (const match of matches) {
      const row = fixtures.get(match.id);
      if (!row || firstRound.has(match.date) || match.result?.status !== 'FINALIZADO') continue;
      if (!days.has(match.date)) {
        const day = el('section', undefined, 'jornada');
        const title = row.closest('.jornada').querySelector('h3').cloneNode(true);
        const list = el('ol');
        day.append(title, list);
        days.set(match.date, {day, list});
      }
      const copy = row.cloneNode(true);
      copy.removeAttribute('data-fixture-id');
      days.get(match.date).list.append(copy);
    }
    recent.replaceChildren(...[...days.values()].map(({day}) => day));
    recent.hidden = !days.size;
  };

  async function refresh() {
    updateDates();
    try {
      const response = await fetch('/api/cuadrangular-navideno', {headers: {Accept: 'application/json'}, cache: 'no-store'});
      if (!response.ok) throw new Error('unavailable');
      const data = await response.json();
      data.groups.forEach(standings);
      data.matches.forEach((match) => {
        const row = fixtures.get(match.id);
        if (row) score(row, match);
      });
      showRecent(data.matches);
      loaded = true;
      message.textContent = '';
      message.className = 'torneo-mensaje solo-lector';
    } catch (_) {
      message.className = 'torneo-mensaje';
      message.textContent = loaded
        ? 'Sin conexión. Se muestran los últimos marcadores recibidos.'
        : 'No se pudieron cargar los marcadores ni las tablas. Se volverá a intentar en unos segundos.';
    }
  }
  refresh();
  setInterval(() => { if (!document.hidden) refresh(); }, 15000);
})();
