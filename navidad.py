"""Resultados del Cuadrangular Navideño, aislados del Mundial de Clubes."""
from navidad_partidos import GRUPOS, partidos_navidad
from models import ErrorValidacion
from services import HTTPError, exigir_administrador, numero


def clasificacion(fixtures, results):
    equipos = sorted({team for match in fixtures.values() for team in (match['home'], match['away'])}, key=str.casefold)
    rows = {name: {'equipo': name, 'pj': 0, 'pg': 0, 'pe': 0, 'pp': 0,
                   'gf': 0, 'gc': 0, 'dg': 0, 'pts': 0} for name in equipos}
    for fixture_id, result in results.items():
        match = fixtures.get(fixture_id)
        if not match or result['estado'] != 'FINALIZADO':
            continue
        home, away = rows[match['home']], rows[match['away']]
        hg, ag = result['goles_local'], result['goles_visitante']
        for row, gf, gc in ((home, hg, ag), (away, ag, hg)):
            row['pj'] += 1; row['gf'] += gf; row['gc'] += gc; row['dg'] += gf-gc
            if gf > gc: row['pg'] += 1; row['pts'] += 3
            elif gf == gc: row['pe'] += 1; row['pts'] += 1
            else: row['pp'] += 1
    return sorted(rows.values(), key=lambda row: (-row['pts'], -row['dg'], -row['gf'], row['equipo'].casefold()))


def estado(conn):
    fixtures = partidos_navidad()
    rows = conn.execute("""SELECT fixture_id,goles_local,goles_visitante,estado,revision
                           FROM copa_resultados WHERE fixture_id LIKE 'navidad-2026:%'""").fetchall()
    results = {row['fixture_id']: row for row in rows}
    matches = []
    for match in fixtures.values():
        result = results.get(match['id'])
        matches.append({**match, 'result': None if not result else {
            'homeGoals': result['goles_local'], 'awayGoals': result['goles_visitante'],
            'status': result['estado'], 'revision': result['revision']}})
    groups = [{'id': group, 'standings': clasificacion(
        {key: match for key, match in fixtures.items() if match['group'] == group}, results)}
        for group in GRUPOS]
    return {'matches': matches, 'groups': groups, 'standings': clasificacion(fixtures, results)}


def guardar(conn, admin_uid, data):
    exigir_administrador(conn, admin_uid)
    fixture = partidos_navidad().get(str(data.get('fixture_id', '')))
    if not fixture:
        raise ErrorValidacion('Selecciona un partido del Cuadrangular Navideño.')
    home = numero(data.get('homeGoals'), 'Goles del local', 0, 99)
    away = numero(data.get('awayGoals'), 'Goles del visitante', 0, 99)
    revision = numero(data.get('revision', 0), 'Versión del resultado', 0, 1000000)
    status = str(data.get('estado', ''))
    if status not in ('EN_JUEGO', 'FINALIZADO'):
        raise ErrorValidacion('Selecciona un estado válido para el partido.')
    if revision == 0:
        conn.execute("""INSERT INTO copa_resultados(fixture_id,fecha,local,visitante,goles_local,goles_visitante,estado,registrado_por)
                        VALUES(%s,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT (fixture_id) DO NOTHING""",
                     (fixture['id'], fixture['round'], fixture['home'], fixture['away'], home, away, status, admin_uid))
    current = conn.execute('SELECT revision,estado FROM copa_resultados WHERE fixture_id=%s FOR UPDATE', (fixture['id'],)).fetchone()
    if not current or current['revision'] != revision:
        raise HTTPError(409, 'Este resultado cambió. Recarga los partidos antes de guardar.')
    if current['estado'] == 'FINALIZADO' and status == 'EN_JUEGO':
        raise ErrorValidacion('Un partido finalizado no puede volver a estar en juego.')
    updated = conn.execute("""UPDATE copa_resultados SET goles_local=%s,goles_visitante=%s,estado=%s,
                              revision=revision+1,registrado_por=%s,actualizado_en=current_timestamp
                              WHERE fixture_id=%s RETURNING revision""",
                           (home, away, status, admin_uid, fixture['id'])).fetchone()
    return {'fixture_id': fixture['id'], 'revision': updated['revision'],
            'message': 'Resultado final publicado y tabla actualizada.' if status == 'FINALIZADO' else 'Marcador en vivo publicado.'}
