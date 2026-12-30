import base64
from io import BytesIO

import pytest
from PIL import Image

import services as s
from manage import cedula_demo
from models import ErrorValidacion
from tests.test_plantel_equipo import datos, equipo, plantel  # noqa: F401


def imagen(size=(1600, 1200), formato="JPEG", modo="RGB", **extra):
    salida = BytesIO()
    Image.effect_noise(size, 60).convert(modo).save(salida, formato, **extra)
    return base64.b64encode(salida.getvalue()).decode()


def test_foto_se_reduce_y_pierde_metadatos(conn, user, equipo):
    exif = Image.Exif()
    exif[0x010F] = "Teléfono"
    s.agregar_jugador(conn, user["id"], equipo, datos(1, 10, foto=imagen((900, 700), exif=exif)))
    foto = s.imagen_equipo(conn, user["id"], equipo, plantel(conn, user, equipo)[0]["foto_id"])
    with Image.open(BytesIO(foto)) as abierta:
        assert abierta.format == "WEBP" and abierta.size == (480, 600) and not abierta.getexif()
    assert len(foto) <= 153_600


def test_corregir_conserva_cambia_o_quita_la_foto(conn, user, equipo):
    s.agregar_jugador(conn, user["id"], equipo, datos(1, 10, foto=imagen((600, 600))))
    antes = plantel(conn, user, equipo)[0]
    s.editar_jugador(conn, user["id"], equipo, datos(1, 11, jugador_id=antes["id"]))
    assert plantel(conn, user, equipo)[0]["foto_id"] == antes["foto_id"]
    s.editar_jugador(conn, user["id"], equipo, datos(1, 11, jugador_id=antes["id"], foto=imagen((500, 500))))
    assert plantel(conn, user, equipo)[0]["foto_id"] not in (None, antes["foto_id"])
    s.editar_jugador(conn, user["id"], equipo, datos(1, 11, jugador_id=antes["id"], foto=""))
    assert plantel(conn, user, equipo)[0]["foto_id"] is None


def test_logo_conserva_transparencia_y_se_quita(conn, user, equipo):
    s.guardar_logo(conn, user["id"], equipo, {"imagen": imagen((500, 300), "PNG", "RGBA")})
    datos_equipo = s.lista_equipo(conn, user["id"], equipo)
    assert datos_equipo["responsable"] == "Persona de Prueba"
    with Image.open(BytesIO(s.imagen_equipo(conn, user["id"], equipo, datos_equipo["logo_id"]))) as logo:
        assert max(logo.size) <= 400
    s.guardar_logo(conn, user["id"], equipo, {"imagen": ""})
    assert s.lista_equipo(conn, user["id"], equipo)["logo_id"] is None


def test_imagenes_privadas_y_se_borran_con_la_jugadora(conn, user, equipo):
    s.agregar_jugador(conn, user["id"], equipo, datos(1, 10, foto=imagen((600, 600))))
    jugadora = plantel(conn, user, equipo)[0]
    otra = s.registrar(conn, {
        "nombre": "Otra Persona", "email": "otra@arena.test", "cedula": cedula_demo(909), "telefono": "0990000001",
        "password": "PruebaSegura!2026", "confirmacion": "PruebaSegura!2026", "consentimiento": True,
    })
    with pytest.raises(s.HTTPError):
        s.imagen_equipo(conn, otra["id"], equipo, jugadora["foto_id"])
    admin = conn.execute("SELECT id FROM usuarios WHERE rol='ADMIN'").fetchone()["id"]
    assert s.imagen_equipo(conn, admin, equipo, jugadora["foto_id"])
    s.retirar_jugador(conn, user["id"], equipo, {"jugador_id": jugadora["id"]})
    assert conn.execute("SELECT count(*) AS n FROM equipo_imagenes").fetchone()["n"] == 0


@pytest.mark.parametrize("mala", ["no-es-base64!", base64.b64encode(b"<svg onload=alert(1)>").decode(), "A" * 1_500_000])
def test_rechaza_archivos_que_no_son_imagen(conn, user, equipo, mala):
    with pytest.raises(ErrorValidacion):
        s.guardar_logo(conn, user["id"], equipo, {"imagen": mala})
