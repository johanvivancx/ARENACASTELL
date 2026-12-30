# Prepara la base temporal

import os
from pathlib import Path
import sys
import uuid
import pytest
import psycopg
from psycopg import sql
from psycopg.conninfo import conninfo_to_dict, make_conninfo
from psycopg.rows import dict_row

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
import db  # Carga .env, sin establecer ninguna conexión.
from manage import cedula_demo
import services as s


@pytest.fixture(scope="session")
def database_url():
    original = os.environ.get("TEST_DATABASE_ADMIN_URL") or os.environ.get("DATABASE_URL")
    if not original:
        pytest.skip("Configura DATABASE_URL con un rol local que pueda crear la base aislada de pruebas.")
    config=conninfo_to_dict(original)
    name="test_arena_"+uuid.uuid4().hex[:12]
    admin=make_conninfo(**{**config,"dbname":"postgres"})
    url=make_conninfo(**{**config,"dbname":name})
    with psycopg.connect(admin,autocommit=True) as conn:
        conn.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))
    with psycopg.connect(url) as conn:
        # Repite los pasos pgAdmin
        for step in sorted((ROOT/"sql/pgadmin").glob('*.sql')):
            if step.name[:2] in {'02','03','04','05','06'}:
                conn.execute(step.read_text(encoding='utf8'))
        conn.execute((ROOT/'sql/migrations/008_control_financiero.sql').read_text(encoding='utf8'))
        conn.execute((ROOT/'sql/migrations/009_resultados_copa.sql').read_text(encoding='utf8'))
        conn.execute((ROOT/'sql/migrations/018_estados_partidos.sql').read_text(encoding='utf8'))
        conn.execute((ROOT/'sql/migrations/019_programacion_copa.sql').read_text(encoding='utf8'))
        conn.execute((ROOT/'sql/migrations/024_formato_copas.sql').read_text(encoding='utf8'))
        conn.execute((ROOT/'sql/migrations/010_movimientos_copa.sql').read_text(encoding='utf8'))
        conn.execute((ROOT/'sql/migrations/011_vocalias_bar_deudas.sql').read_text(encoding='utf8'))
        conn.execute((ROOT/'sql/migrations/020_inscripciones_copa.sql').read_text(encoding='utf8'))
        conn.execute((ROOT/'sql/migrations/023_anular_fiados_bar.sql').read_text(encoding='utf8'))
        conn.execute((ROOT/'sql/migrations/025_abonos_deudas_bar.sql').read_text(encoding='utf8'))
        conn.execute((ROOT/'sql/migrations/026_acuerdo_colombia.sql').read_text(encoding='utf8'))
        conn.execute((ROOT/'sql/migrations/027_deudores_restaurante.sql').read_text(encoding='utf8'))
        conn.execute((ROOT/'sql/migrations/021_corregir_carnets_colombia.sql').read_text(encoding='utf8'))
        conn.execute((ROOT/'sql/migrations/022_carnets_egipto.sql').read_text(encoding='utf8'))
        conn.execute((ROOT/'sql/migrations/012_reservas_manuales_hoy.sql').read_text(encoding='utf8'))
        conn.execute((ROOT/'sql/migrations/013_escuela_manual.sql').read_text(encoding='utf8'))
        conn.execute((ROOT/'sql/migrations/014_actividad_administrativa.sql').read_text(encoding='utf8'))
        conn.execute((ROOT/'sql/migrations/015_copa_mvp.sql').read_text(encoding='utf8'))
        conn.execute((ROOT/'sql/migrations/016_retiro_alumnos_chaca.sql').read_text(encoding='utf8'))
        conn.execute((ROOT/'sql/migrations/017_anular_inscripcion_web_prueba.sql').read_text(encoding='utf8'))
        conn.execute((ROOT/'sql/migrations/029_numeros_camiseta.sql').read_text(encoding='utf8'))
        conn.execute((ROOT/'sql/migrations/031_imagenes_equipos.sql').read_text(encoding='utf8'))
    yield url
    # Borra solo la base temporal
    assert name.startswith("test_arena_") and len(name)==23
    with psycopg.connect(admin,autocommit=True) as conn:
        conn.execute(sql.SQL("DROP DATABASE {} WITH (FORCE)").format(sql.Identifier(name)))


@pytest.fixture
def conn(database_url,monkeypatch):
    monkeypatch.setenv("DATABASE_URL",database_url)
    with psycopg.connect(database_url,row_factory=dict_row,options="-c timezone=America/Guayaquil") as connection:
        assert connection.info.dbname.startswith("test_arena_")
        connection.execute("TRUNCATE usuarios,torneos,canchas,horarios_chaca,intentos_acceso,copa_inscripciones_equipos RESTART IDENTITY CASCADE")
        connection.execute((ROOT/"sql/seed.sql").read_text(encoding="utf8"))
        connection.execute((ROOT/'sql/migrations/020_inscripciones_copa.sql').read_text(encoding='utf8'))
        connection.execute((ROOT/'sql/migrations/021_corregir_carnets_colombia.sql').read_text(encoding='utf8'))
        connection.execute((ROOT/'sql/migrations/022_carnets_egipto.sql').read_text(encoding='utf8'))
        connection.execute("UPDATE torneos SET nombre='Torneo de prueba', fecha_inicio=current_date+30, abierto=true, max_jugadores=20 WHERE id=1")
        connection.execute("""INSERT INTO usuarios(nombre,email,cedula,telefono,password_hash,rol)
            VALUES('Administrador de pruebas','revision@arena.test',%s,'0990000000',%s,'ADMIN')""",
            (cedula_demo(99001), 'hash-no-utilizable-para-iniciar-sesion'.ljust(64, 'x')))
        connection.execute((ROOT/'sql/migrations/026_acuerdo_colombia.sql').read_text(encoding='utf8'))
        connection.commit()
        yield connection


@pytest.fixture
def user(conn):
    return s.registrar(conn,{
        "nombre":"Persona de Prueba","email":"prueba@arena.test","cedula":cedula_demo(101),
        "telefono":"0990000000","password":"PruebaSegura!2026","confirmacion":"PruebaSegura!2026","consentimiento":True})


@pytest.fixture
def pay_data():
    return {"metodo":"TRANSFERENCIA","acepta_simulacion":True,"referencia_transferencia":"TEST-TRANSFERENCIA"}


def confirmar_transferencia(conn, uid, oid, data):
    """Los escenarios de pagos completos ahora incluyen la revisión administrativa."""
    s.pagar(conn, uid, oid, {"referencia_transferencia":"TEST-TRANSFERENCIA", **data})
    order = s.detalle_orden(conn, uid, oid)
    admin = conn.execute("SELECT id FROM usuarios WHERE email='revision@arena.test'").fetchone()['id']
    return s.revisar_transferencia(conn, admin, oid, {"revision":order['revision_pago']}, aprobar=True)


@pytest.fixture(autouse=True)
def impedir_envios_reales(monkeypatch):
    import correos
    monkeypatch.setenv("SMTP_ENABLED","false")
    monkeypatch.delenv("MAIL_PROVIDER", raising=False)
    def blocked(*args,**kwargs):
        raise AssertionError("Las pruebas no pueden enviar correos reales.")
    monkeypatch.setattr(correos.smtplib,"SMTP",blocked)
    monkeypatch.setattr(correos.smtplib,"SMTP_SSL",blocked)
    monkeypatch.setattr(correos.resend.Emails,"send",blocked)
