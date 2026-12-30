-- Logo del equipo y foto de cada jugador, ya reducidos por el servidor (WebP).
-- Son privados: los ve quien maneja el equipo y la administración.
-- jugador_id vacío = logo del equipo. Al retirar a un jugador se borra su foto.
CREATE TABLE IF NOT EXISTS equipo_imagenes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  equipo_id bigint NOT NULL REFERENCES equipos(id) ON DELETE CASCADE,
  jugador_id bigint REFERENCES jugadores(id) ON DELETE CASCADE,
  imagen bytea NOT NULL CHECK (octet_length(imagen) BETWEEN 1 AND 153600),
  creado_en timestamptz NOT NULL DEFAULT current_timestamp
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_equipo_logo ON equipo_imagenes(equipo_id) WHERE jugador_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_jugador_foto ON equipo_imagenes(jugador_id) WHERE jugador_id IS NOT NULL;
