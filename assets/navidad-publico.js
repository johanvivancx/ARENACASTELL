(() => {
  const bodies = new Map(['A', 'B'].map((id) => [id, document.getElementById(`navidad-standings-${id}`)]));
  const message = document.getElementById('navidad-table-message');
  const fixtures = new Map([...document.querySelectorAll('.navidad-days [data-fixture-id]')].map((row) => [row.dataset.fixtureId, row]));
  const logos = {'La Última y Nos Vamos':'la-ultima', 'Los Primates':'primates',
    'Súper Campeones':'campeones', 'Titans F.C.':'titans', 'Los Ñaños':'nanos',
    'Garra Charrúa':'charrua', 'Los Gatitos':'gatitos', 'Los Mejores Hombres del Mundo':'mejores'};
  if ([...bodies.values()].some((body) => !body) || !message) return;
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
      data.groups.forEach((group) => {
      const body = bodies.get(group.id);
      if (!body) return;
      const rows = group.standings.map((team, index) => {
        const tr = el('tr');
        tr.append(el('td', String(index + 1)));
        const nameCell = el('td');
        const nameWrap = el('span', undefined, 'navidad-table-team');
        if (logos[team.equipo]) {
          const img = el('img'); img.src = `../assets/equipos-navidad/${logos[team.equipo]}.webp`;
          img.alt = ''; img.width = 36; img.height = 36; img.loading = 'lazy';
          nameWrap.append(img);
        }
        nameWrap.append(el('span', team.equipo)); nameCell.append(nameWrap); tr.append(nameCell);
        [team.pts, team.pj, team.pg, team.pe, team.pp, team.gf, team.gc, team.dg > 0 ? `+${team.dg}` : team.dg].forEach((value) => tr.append(el('td', String(value))));
        return tr;
      });
      body.replaceChildren(...rows);
      });
      const completed = data.matches.filter((match) => match.result?.status === 'FINALIZADO').length;
      message.textContent = completed ? `${completed} ${completed === 1 ? 'partido finalizado' : 'partidos finalizados'} · Tablas actualizadas` : 'Aún no hay resultados finalizados. Las tablas se actualizarán al publicar los marcadores.';
      data.matches.forEach((match) => {
        const row = fixtures.get(match.id);
        if (!row) return;
        if (!row.dataset.teamsReady) {
          const pair = el('span', undefined, 'navidad-match-teams');
          [match.home, match.away].forEach((team, i) => {
            if (i) pair.append(el('span', 'vs.', 'navidad-match-versus'));
            const entry = el('span', undefined, 'navidad-match-team');
            if (logos[team]) {
              const img = el('img'); img.src = `../assets/equipos-navidad/${logos[team]}.webp`;
              img.alt = ''; img.width = 32; img.height = 32; img.loading = 'lazy';
              entry.append(img);
            }
            entry.append(el('span', team)); pair.append(entry);
          });
          row.replaceChild(pair, row.querySelector('span'));
          row.dataset.teamsReady = 'true';
        }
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
