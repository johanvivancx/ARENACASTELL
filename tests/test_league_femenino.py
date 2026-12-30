from datetime import date
from pathlib import Path

import pytest

import services as s
from models import ErrorValidacion


ROOT = Path(__file__).resolve().parents[1]
MIGRACION = (ROOT / "sql/migrations/030_league_castell_femenino.sql").read_text(encoding="utf8")
NOMBRE = "League Castell Femenino 2027"


def torneo(conn):
    return conn.execute("SELECT * FROM torneos WHERE nombre=%s", (NOMBRE,)).fetchone()


def test_femenino_abre_inscripcion_gratuita(conn, user):
    conn.execute(MIGRACION)
    fila = torneo(conn)
    assert fila["costo"] == 0 and fila["abierto"] and fila["max_jugadores"] == 20
    assert fila["fecha_inicio"] == date(2027, 1, 22)

    conn.execute("UPDATE torneos SET fecha_inicio=current_date+10 WHERE id=%s", (fila["id"],))
    orden = s.inscribir_torneo(conn, user["id"], {
        "torneo_id": fila["id"], "equipo": "Leonas FC", "acepta_reglamento": True,
    })
    equipo = conn.execute("SELECT * FROM equipos WHERE orden_id=%s", (orden["id"],)).fetchone()
    assert orden["gratuita"] is True and equipo["estado"] == "CONFIRMADO"
    assert conn.execute("SELECT 1 FROM pagos WHERE orden_id=%s", (orden["id"],)).fetchone() is None
    publico = next(t for t in s.catalogo(conn)["torneos"] if t["nombre"] == NOMBRE)
    assert publico["disponibles"] == fila["cupos"] - 1


def test_reiniciar_no_pisa_cambios_ni_reabre(conn, user):
    conn.execute(MIGRACION)
    conn.execute("UPDATE torneos SET cupos=8,abierto=false WHERE nombre=%s", (NOMBRE,))
    conn.execute(MIGRACION)
    fila = torneo(conn)
    assert fila["cupos"] == 8 and fila["abierto"] is False
    with pytest.raises(ErrorValidacion):
        s.inscribir_torneo(conn, user["id"], {
            "torneo_id": fila["id"], "equipo": "Tarde FC", "acepta_reglamento": True,
        })
