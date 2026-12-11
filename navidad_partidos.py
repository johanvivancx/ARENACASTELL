"""Programación del Cuadrangular Navideño, separada del Mundial histórico."""

ENCUENTROS = (
    ('11', '19:00', 'La Última y Nos Vamos', 'Los Primates'),
    ('11', '20:00', 'Súper Campeones', 'Titans F.C.'),
    ('11', '21:00', 'La Última y Nos Vamos', 'Súper Campeones'),
    ('11', '22:00', 'Titans F.C.', 'Los Primates'),
    ('12', '17:30', 'Los Ñaños', 'Los Mejores Hombres del Mundo'),
    ('12', '18:30', 'Garra Charrúa', 'Los Gatitos'),
    ('12', '19:30', 'Los Gatitos', 'Los Ñaños'),
    ('12', '20:30', 'Garra Charrúa', 'Los Mejores Hombres del Mundo'),
)


def partidos_navidad():
    return {f'navidad-2026:{day}:{time}': {
        'id': f'navidad-2026:{day}:{time}', 'round': 1,
        'date': f'2026-12-{day}', 'time': time,
        'home': home, 'away': away, 'tournament': 'Cuadrangular Navideño',
    } for day, time, home, away in ENCUENTROS}
