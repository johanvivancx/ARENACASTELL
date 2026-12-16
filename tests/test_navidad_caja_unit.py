from datetime import date
from decimal import Decimal

import pytest
import copa_caja as caja
from models import ErrorValidacion
from navidad_partidos import partidos_navidad


class Result:
    def __init__(self, row=None):
        self.row = row
    def fetchone(self):
        return self.row


class Connection:
    def __init__(self, paid=0):
        self.paid = paid
    def execute(self, query, args=None):
        if 'COALESCE(sum(monto)' in query:
            return Result({'total': Decimal(self.paid)})
        if 'INSERT INTO copa_movimientos' in query:
            return Result({'id': 123})
        return Result()


def test_programacion_navidad_y_vocalias_independientes(monkeypatch):
    monkeypatch.setattr(caja, 'exigir_administrador', lambda *_: None)
    monkeypatch.setattr(caja, 'partidos', lambda *_: {})
    monkeypatch.setattr(caja, '_fecha', lambda _: date(2026, 12, 11))
    fixtures = partidos_navidad()
    assert len(fixtures) == 12
    fixture = next(iter(fixtures.values()))
    assert fixture['home'] == 'La Última y Nos Vamos'
    data = {'tipo':'INGRESO', 'cuenta':'VOCALIAS', 'monto':'10',
            'fecha':'2026-12-11', 'concepto':'Vocalía navideña',
            'fixture_id':fixture['id'], 'equipo':fixture['home']}
    assert caja.registrar(Connection(), 1, data)['id'] == 123
    with pytest.raises(ErrorValidacion, match='ya pagó'):
        caja.registrar(Connection(10), 1, data)
    with pytest.raises(ErrorValidacion, match='equipo de un partido'):
        caja.registrar(Connection(), 1, {**data, 'equipo':'Otro equipo'})


def test_resumen_muestra_dos_cobros_por_partido(monkeypatch):
    monkeypatch.setattr(caja, 'exigir_administrador', lambda *_: None)
    monkeypatch.setattr(caja, 'partidos', lambda *_: {})
    monkeypatch.setattr(caja, '_movimientos', lambda *_: [])
    monkeypatch.setattr(caja, '_estado_deudas_bar', lambda *_: {
        'deudas': [], 'deudores': [], 'pendiente': Decimal('0'), 'abonos': []})
    resumen = caja.resumen(Connection(), 1, '2026-12-11')
    assert len(resumen['vocalias']) == 16
    assert resumen['vocalias_esperadas'] == Decimal('160.00')
    assert all(v['esperado'] == Decimal('10.00') for v in resumen['vocalias'])
