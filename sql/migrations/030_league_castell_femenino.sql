-- Abre la inscripción web gratuita de League Castell Femenino.
-- Solo crea la convocatoria si aún no existe: los cambios posteriores hechos en
-- la base (cupos, cierre, fechas) y los equipos inscritos no se tocan.
-- Las inscripciones se cierran solas el día en que empieza el torneo.
INSERT INTO torneos(
  nombre,descripcion,fecha_inicio,costo,cupos,max_jugadores,
  visible,abierto,inscripcion_desde,inscripcion_hasta
)
VALUES (
  'League Castell Femenino 2027',
  'Torneo femenino de fútbol 7 en Arena Castell. Empieza el 22 de enero de 2027. Hasta 20 jugadoras por equipo.',
  DATE '2027-01-22',0.00,16,20,true,true,NULL,NULL
)
ON CONFLICT (nombre) DO NOTHING;
