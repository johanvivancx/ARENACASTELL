(() => {
  const body = document.getElementById('navidad-standings-body');
  const message = document.getElementById('navidad-table-message');
  const fixtures = [...document.querySelectorAll('.navidad-days li')];
  if (!body || !message) return;
  const el = (tag, value, name) => {
    const node = document.createElement(tag);
    if (value !== undefined) node.textContent = value;
    if (name) node.className = name;
    return node;
  };
  async function refresh() {
    try {
      const response = await fetch('/api/cuadrangular-navideno', {headers: {Accept: 'application/json'}, cache: 'no-store'});
      if (!response.ok) throw new Error('unavailable');
      const data = await response.json();
      const rows = data.standings.map((team, index) => {
        const tr = el('tr');
        [index + 1, team.equipo, team.pj, team.pg, team.pe, team.pp, team.gf, team.gc, team.dg > 0 ? `+${team.dg}` : team.dg, team.pts].forEach((value) => tr.append(el('td', String(value))));
        return tr;
      });
      body.replaceChildren(...rows);
      const completed = data.matches.filter((match) => match.result?.status === 'FINALIZADO').length;
      message.textContent = completed ? `${completed} ${completed === 1 ? 'partido finalizado' : 'partidos finalizados'} · Tabla actualizada` : 'Aún no hay resultados finalizados. La tabla se actualizará al publicar los marcadores.';
      data.matches.forEach((match, index) => {
        const row = fixtures[index];
        if (!row) return;
        row.querySelector('.navidad-score')?.remove();
        if (match.result) {
          const score = el('strong', `${match.result.homeGoals} – ${match.result.awayGoals}`, 'navidad-score');
          score.setAttribute('aria-label', `${match.result.status === 'FINALIZADO' ? 'Finalizado' : 'En juego'}: ${match.result.homeGoals} a ${match.result.awayGoals}`);
          score.append(el('small', match.result.status === 'FINALIZADO' ? 'Finalizado' : 'En juego'));
          row.append(score);
        }
      });
    } catch (_) {
      message.textContent = 'No se pudo cargar la tabla. Inténtalo de nuevo en unos momentos.';
    }
  }
  refresh();
  setInterval(() => { if (!document.hidden) refresh(); }, 15000);
})();
