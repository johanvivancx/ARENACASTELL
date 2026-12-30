import pytest

import services as s
from manage import cedula_demo
from models import ErrorValidacion


@pytest.fixture
def equipo(conn, user):
    conn.execute("UPDATE torneos SET costo=0 WHERE id=1")
    orden = s.inscribir_torneo(conn, user["id"], {
        "torneo_id": 1, "equipo": "Leonas FC", "acepta_reglamento": True,
    })
    return conn.execute("SELECT id FROM equipos WHERE orden_id=%s", (orden["id"],)).fetchone()["id"]


def datos(n, dorsal, **extra):
    return {"nombre": f"Jugadora Número {n}", "cedula": cedula_demo(700 + n), "numero_camiseta": dorsal, **extra}


def plantel(conn, user, equipo):
    return s.lista_equipo(conn, user["id"], equipo)["jugadores"]


def test_corrige_datos_sin_perder_el_registro(conn, user, equipo):
    s.agregar_jugador(conn, user["id"], equipo, datos(1, 10))
    antes = plantel(conn, user, equipo)[0]
    s.editar_jugador(conn, user["id"], equipo, datos(1, 7, jugador_id=antes["id"], nombre="Ana Pérez"))
    despues = plantel(conn, user, equipo)[0]
    assert (despues["id"], despues["posicion"]) == (antes["id"], antes["posicion"])
    assert despues["nombre"] == "Ana Pérez" and despues["numero_camiseta"] == 7


def test_no_repite_dorsal_ni_cedula(conn, user, equipo):
    s.agregar_jugador(conn, user["id"], equipo, datos(1, 10))
    s.agregar_jugador(conn, user["id"], equipo, datos(2, 11))
    segunda = plantel(conn, user, equipo)[1]["id"]
    with pytest.raises(ErrorValidacion, match="camiseta #10"):
        s.editar_jugador(conn, user["id"], equipo, datos(2, 10, jugador_id=segunda))
    with pytest.raises(ErrorValidacion, match="cédula ya está registrada"):
        s.editar_jugador(conn, user["id"], equipo, datos(1, 11, jugador_id=segunda))
    with pytest.raises(ErrorValidacion, match="cédula ya está registrada"):
        s.agregar_jugador(conn, user["id"], equipo, datos(1, 12))


def test_no_corrige_equipos_ajenos_ni_listas_cerradas(conn, user, equipo):
    s.agregar_jugador(conn, user["id"], equipo, datos(1, 10))
    jugadora = plantel(conn, user, equipo)[0]["id"]
    otra = s.registrar(conn, {
        "nombre": "Otra Persona", "email": "otra@arena.test", "cedula": cedula_demo(909), "telefono": "0990000001",
        "password": "PruebaSegura!2026", "confirmacion": "PruebaSegura!2026", "consentimiento": True,
    })
    with pytest.raises(s.HTTPError):
        s.editar_jugador(conn, otra["id"], equipo, datos(1, 9, jugador_id=jugadora))
    with pytest.raises(s.HTTPError):
        s.editar_jugador(conn, user["id"], equipo, datos(3, 9, jugador_id=jugadora + 999))
    conn.execute("UPDATE torneos SET fecha_inicio=current_date WHERE id=1")
    with pytest.raises(ErrorValidacion, match="cerrada"):
        s.editar_jugador(conn, user["id"], equipo, datos(1, 9, jugador_id=jugadora))
