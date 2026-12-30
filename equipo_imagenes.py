"""Logo y fotos de los equipos: se reducen, se limpian y se guardan en PostgreSQL."""

import base64
import binascii
from io import BytesIO

from PIL import Image, ImageOps, UnidentifiedImageError

from models import ErrorValidacion

LOGO = (400, 400)
FOTO = (480, 600)
MAX_ENTRADA = 1_000_000
MAX_GUARDADO = 153_600


def _reducir(encoded, foto):
    """Devuelve un WebP liviano y sin metadatos (ubicación, cámara) de la imagen recibida."""
    try:
        if not isinstance(encoded, str) or len(encoded) > MAX_ENTRADA * 4 // 3 + 4:
            raise ValueError("Tamaño no permitido")
        raw = base64.b64decode(encoded, validate=True)
        with Image.open(BytesIO(raw), formats=("JPEG", "PNG", "WEBP")) as source:
            if source.width * source.height > 12_000_000:
                raise ValueError("Dimensiones no permitidas")
            image = ImageOps.exif_transpose(source)
            if foto:
                image = ImageOps.fit(image.convert("RGB"), FOTO, Image.Resampling.LANCZOS, centering=(0.5, 0.35))
            else:
                image = image.convert("RGBA")
                image.thumbnail(LOGO, Image.Resampling.LANCZOS)
        clean = Image.new(image.mode, image.size)
        clean.paste(image)
        for quality in (82, 68, 50):
            output = BytesIO()
            clean.save(output, format="WEBP", quality=quality, method=4)
            if output.tell() <= MAX_GUARDADO:
                return output.getvalue()
        raise ValueError("Imagen demasiado pesada")
    except (ValueError, binascii.Error, OSError, UnidentifiedImageError, Image.DecompressionBombError):
        raise ErrorValidacion("No pudimos leer esa imagen. Usa una foto JPG, PNG o WebP.") from None


def guardar(conn, team_id, encoded, player_id=None):
    """Reemplaza la imagen; un texto vacío la quita."""
    image = _reducir(encoded, foto=player_id is not None) if encoded else None
    conn.execute(
        "DELETE FROM equipo_imagenes WHERE equipo_id=%s AND jugador_id IS NOT DISTINCT FROM %s::bigint",
        (team_id, player_id),
    )
    if image:
        # Cada cambio crea un id nuevo: así el navegador nunca muestra la foto anterior.
        conn.execute(
            "INSERT INTO equipo_imagenes(equipo_id,jugador_id,imagen) VALUES(%s,%s,%s)",
            (team_id, player_id, image),
        )
