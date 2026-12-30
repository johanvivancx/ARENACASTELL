"""Vaciar todas las cajas de la Copa y forzar el borrado de un equipo de prueba con pago."""
from datetime import datetime
from decimal import Decimal

import pytest

import copa
import copa_caja as caja
import services as s
from manage import cedula_demo
from models import ErrorValidacion, Usuario
from services import HTTPError, TZ


def _owner(conn, monkeypatch):
    admin = conn.execute("SELECT id FROM usuarios WHERE email='revision@arena.test'").fetchone()["id"]
    monkeypatch.setenv("ADMIN_OWNER_EMAIL", "revision@arena.test")
    monkeypatch.setenv("ADMIN_CREATION_SECRET", "clave-de-pruebas-de-mas-de-veinte-caracteres")
    owner = Usuario.desde_fila(conn.execute("SELECT * FROM usuarios WHERE id=%s", (admin,)).fetchone())
    owner.set_password("PruebaSegura!2026")
    conn.execute("UPDATE usuarios SET password_hash=%s WHERE id=%s", (owner.get_password_hash(), admin))
    return admin


def _save(conn, admin, kind, account, amount, **extra):
    return caja.registrar(conn, admin, {"tipo": kind, "cuenta": account, "monto": amount,
        "fecha": datetime.now(TZ).date().isoformat(),
        "concepto": extra.pop("concepto", "Movimiento de prueba"), **extra})["id"]


def test_vaciar_cajas_borra_todo_y_exige_propietario_y_clave(conn, monkeypatch):
    admin = _owner(conn, monkeypatch)
    day = datetime.now(TZ).date().isoformat()
    _save(conn, admin, "APERTURA", "DISPONIBLE", "100")
    _save(conn, admin, "INGRESO", "BAR", "40")
    _save(conn, admin, "INGRESO", "ENTRADAS", "30")
    fixture = next(iter(copa.catalogo()[0].values()))
    _save(conn, admin, "INGRESO", "VOCALIAS", "10", fixture_id=fixture["id"], equipo=fixture["home"])
    debt = caja.registrar_deuda_bar(conn, admin, {"fecha": day, "nombre": "Cliente", "monto": "6", "concepto": "Fiado de prueba"})["id"]
    caja.cobrar_deuda_bar(conn, admin, debt, {"fecha": day})

    preview = caja.vista_previa_vaciar_cajas(conn, admin)
    assert preview["bar"] >= 1 and preview["entradas"] == 1 and preview["vocalias"] == 1
    assert preview["deudas_bar"] == 1 and preview["movimientos"] >= 4

    # un administrador que no es el propietario no puede
    otro = Usuario("Otro Admin", "otroadmin@arena.test", cedula_demo(811), "0990000811")
    otro.set_password("PruebaSegura!2026")
    oid = conn.execute("""INSERT INTO usuarios(nombre,email,cedula,telefono,password_hash,rol)
        VALUES(%s,%s,%s,%s,%s,'ADMIN') RETURNING id""",
        (otro.nombre, otro.email, otro.cedula, otro.telefono, otro.get_password_hash())).fetchone()["id"]
    with pytest.raises(HTTPError):
        caja.vaciar_cajas_copa(conn, oid, {"confirmacion": "BORRAR CAJAS", "password": "PruebaSegura!2026", "resumen": preview})
    # confirmación incorrecta
    with pytest.raises(ErrorValidacion):
        caja.vaciar_cajas_copa(conn, admin, {"confirmacion": "borrar", "password": "PruebaSegura!2026", "resumen": preview})
    # contraseña incorrecta
    with pytest.raises(HTTPError):
        caja.vaciar_cajas_copa(conn, admin, {"confirmacion": "BORRAR CAJAS", "password": "mala", "resumen": preview})
    # resumen viejo tras un cambio
    _save(conn, admin, "INGRESO", "BAR", "3")
    with pytest.raises(HTTPError):
        caja.vaciar_cajas_copa(conn, admin, {"confirmacion": "BORRAR CAJAS", "password": "PruebaSegura!2026", "resumen": preview})

    fresh = caja.vista_previa_vaciar_cajas(conn, admin)
    result = caja.vaciar_cajas_copa(conn, admin, {"confirmacion": "BORRAR CAJAS", "password": "PruebaSegura!2026", "resumen": fresh})
    assert result["eliminados"] == fresh["movimientos"] + fresh["deudas_bar"] + fresh["abonos_bar"]
    vacio = caja.vista_previa_vaciar_cajas(conn, admin)
    assert (vacio["movimientos"], vacio["deudas_bar"], vacio["abonos_bar"]) == (0, 0, 0)
    assert conn.execute("SELECT count(*) AS n FROM copa_movimientos").fetchone()["n"] == 0
    assert conn.execute("SELECT count(*) AS n FROM copa_bar_deudas").fetchone()["n"] == 0


def _equipo_pagado(conn, admin, nombre):
    torneo = conn.execute("SELECT id FROM torneos LIMIT 1").fetchone()["id"]
    conn.execute("SET session_replication_role = replica")
    oid = conn.execute("""INSERT INTO ordenes(usuario_id,tipo,descripcion,monto)
        VALUES(%s,'TORNEO',%s,25) RETURNING id""", (admin, f"Inscripción {nombre}")).fetchone()["id"]
    conn.execute("INSERT INTO pagos(orden_id,monto,metodo,referencia,simulado) VALUES(%s,25,'EFECTIVO',%s,true)", (oid, f"REF-{nombre}"))
    conn.execute("UPDATE ordenes SET estado='PAGADA' WHERE id=%s", (oid,))
    eid = conn.execute("INSERT INTO equipos(orden_id,torneo_id,nombre,estado) VALUES(%s,%s,%s,'CONFIRMADO') RETURNING id", (oid, torneo, nombre)).fetchone()["id"]
    conn.execute("INSERT INTO jugadores(equipo_id,nombre,cedula,numero_camiseta,posicion) VALUES(%s,'Jugador Prueba',%s,7,1)", (eid, cedula_demo(733)))
    conn.execute("SET session_replication_role = origin")
    return eid, oid


def test_forzar_borrado_de_equipo_con_pago_solo_el_propietario(conn, monkeypatch):
    admin = _owner(conn, monkeypatch)
    eid, oid = _equipo_pagado(conn, admin, "Bambinos")

    # sin forzar: se bloquea por el cobro relacionado
    with pytest.raises(ErrorValidacion, match="cobro relacionado"):
        s.eliminar_equipo_prueba(conn, admin, eid, {"confirmacion": "Bambinos"})
    # forzar con contraseña incorrecta
    with pytest.raises(HTTPError):
        s.eliminar_equipo_prueba(conn, admin, eid, {"confirmacion": "Bambinos", "forzar": True, "password": "mala"})
    # forzar correcto: borra equipo, pago y orden
    result = s.eliminar_equipo_prueba(conn, admin, eid, {"confirmacion": "Bambinos", "forzar": True, "password": "PruebaSegura!2026"})
    assert "eliminado por completo" in result["message"]
    assert conn.execute("SELECT count(*) AS n FROM equipos WHERE id=%s", (eid,)).fetchone()["n"] == 0
    assert conn.execute("SELECT count(*) AS n FROM pagos WHERE orden_id=%s", (oid,)).fetchone()["n"] == 0
    assert conn.execute("SELECT count(*) AS n FROM ordenes WHERE id=%s", (oid,)).fetchone()["n"] == 0
    assert conn.execute("SELECT count(*) AS n FROM jugadores WHERE equipo_id=%s", (eid,)).fetchone()["n"] == 0
