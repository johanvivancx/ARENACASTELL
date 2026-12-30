import pytest
import re
from pathlib import Path
import navidad
from models import ErrorValidacion
from services import HTTPError


def test_programacion_html_coincide_con_ids_del_servidor():
    # El Cuadrangular Navideño ya no se muestra en la web; el backend conserva sus partidos.
    html = (Path(__file__).resolve().parents[1] / 'pages' / 'torneos.html').read_text(encoding='utf8')
    assert 'data-fixture-id' not in html
    assert len(navidad.partidos_navidad()) == 12


def test_tabla_solo_suma_finalizados_y_ordena_por_puntos():
    fixtures = navidad.partidos_navidad()
    ids = list(fixtures)
    results = {
        ids[0]: {'estado': 'FINALIZADO', 'goles_local': 3, 'goles_visitante': 1},
        ids[1]: {'estado': 'FINALIZADO', 'goles_local': 2, 'goles_visitante': 2},
        ids[2]: {'estado': 'EN_JUEGO', 'goles_local': 0, 'goles_visitante': 8},
        'otro-torneo': {'estado': 'FINALIZADO', 'goles_local': 50, 'goles_visitante': 0},
    }
    rows = navidad.clasificacion(fixtures, results)
    assert len(rows) == 8
    teams = {r['equipo']: r for r in rows}
    assert teams['La Última y Nos Vamos']['pts'] == 3
    assert teams['La Última y Nos Vamos']['pj'] == 1
    assert teams['Los Primates']['pp'] == 1
    assert teams['Súper Campeones']['pts'] == teams['Titans F.C.']['pts'] == 1
    assert rows[0]['equipo'] == 'La Última y Nos Vamos'


def test_corregir_resultado_recalcula_sin_contar_dos_veces():
    fixtures = navidad.partidos_navidad()
    key = next(iter(fixtures))
    before = navidad.clasificacion(fixtures, {key: {'estado':'FINALIZADO','goles_local':4,'goles_visitante':1}})
    after = navidad.clasificacion(fixtures, {key: {'estado':'FINALIZADO','goles_local':0,'goles_visitante':2}})
    assert next(x for x in before if x['equipo'] == 'Los Primates')['pts'] == 0
    changed = next(x for x in after if x['equipo'] == 'Los Primates')
    assert (changed['pts'], changed['pj'], changed['gf']) == (3, 1, 2)


def test_dos_grupos_y_proxima_fecha_preservan_partidos_anteriores():
    fixtures = navidad.partidos_navidad()
    assert len(fixtures) == 12
    assert sum(m['date'] == '2026-12-18' for m in fixtures.values()) == 2
    assert sum(m['date'] == '2026-12-19' for m in fixtures.values()) == 2
    assert 'navidad-2026:11:19:00' in fixtures
    for group in ('A', 'B'):
        group_matches = {key: m for key, m in fixtures.items() if m['group'] == group}
        rows = navidad.clasificacion(group_matches, {})
        assert len(rows) == 4
        assert {r['equipo'] for r in rows} == set(navidad.GRUPOS[group])


class LecturaResultados:
    def __init__(self, rows): self.rows = rows
    def execute(self, *_): return self
    def fetchall(self): return self.rows


def test_resultados_confirmados_y_tablas_por_grupo():
    stale = {'fixture_id': 'navidad-2026:11:22:00', 'goles_local': 0,
             'goles_visitante': 0, 'estado': 'EN_JUEGO', 'revision': 1}
    state = navidad.estado(LecturaResultados([stale]))
    matches = {m['id']: m['result'] for m in state['matches']}
    assert sum(result is not None for result in matches.values()) == 8
    assert matches[stale['fixture_id']] == {'homeGoals': 4, 'awayGoals': 7, 'status': 'FINALIZADO', 'revision': 1}
    assert matches['navidad-2026:12:20:30']['homeGoals'] == 8
    assert [(r['equipo'], r['pts']) for r in state['groups'][0]['standings']] == [
        ('La Última y Nos Vamos', 6), ('Los Primates', 3), ('Súper Campeones', 3), ('Titans F.C.', 0)]
    assert [(r['equipo'], r['pts']) for r in state['groups'][1]['standings']] == [
        ('Los Gatitos', 6), ('Los Ñaños', 3), ('Garra Charrúa', 3), ('Los Mejores Hombres del Mundo', 0)]


def test_correccion_de_administracion_tiene_prioridad():
    row = {'fixture_id': 'navidad-2026:11:22:00', 'goles_local': 5,
           'goles_visitante': 7, 'estado': 'FINALIZADO', 'revision': 2}
    state = navidad.estado(LecturaResultados([row]))
    match = next(m for m in state['matches'] if m['id'] == row['fixture_id'])
    assert match['result']['homeGoals'] == 5
    assert match['result']['revision'] == 2


def test_rechaza_partidos_y_estados_invalidos(monkeypatch):
    monkeypatch.setattr(navidad, 'exigir_administrador', lambda *_: None)
    with pytest.raises(ErrorValidacion):
        navidad.guardar(None, 1, {'fixture_id':'otro-torneo'})
    fixture = next(iter(navidad.partidos_navidad()))
    with pytest.raises(ErrorValidacion):
        navidad.guardar(None, 1, {'fixture_id':fixture, 'homeGoals':0,'awayGoals':0,'revision':0,'estado':'CANCELADO'})


class MockRow:
    def __init__(self, value): self.value = value
    def fetchone(self): return self.value


class MockConnection:
    def __init__(self, revision, status): self.revision, self.status = revision, status
    def execute(self, query, params=None):
        if 'SELECT revision,estado' in query:
            return MockRow({'revision': self.revision, 'estado': self.status})
        if 'UPDATE copa_resultados' in query:
            return MockRow({'revision': self.revision + 1})
        return MockRow(None)


def test_publicar_corregir_y_evitar_sobrescrituras(monkeypatch):
    monkeypatch.setattr(navidad, 'exigir_administrador', lambda *_: None)
    fixture = next(iter(navidad.partidos_navidad()))
    data = {'fixture_id':fixture, 'homeGoals':2,'awayGoals':1,'revision':1,'estado':'FINALIZADO'}
    assert navidad.guardar(MockConnection(1, 'EN_JUEGO'), 1, data)['revision'] == 2
    assert navidad.guardar(MockConnection(1, 'FINALIZADO'), 1, data)['revision'] == 2
    with pytest.raises(HTTPError) as err:
        navidad.guardar(MockConnection(2, 'FINALIZADO'), 1, data)
    assert err.value.status == 409
    with pytest.raises(ErrorValidacion):
        navidad.guardar(MockConnection(1, 'FINALIZADO'), 1, {**data, 'estado':'EN_JUEGO'})
