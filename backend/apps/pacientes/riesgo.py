"""Puntaje heurístico (0-100) de riesgo de abandono de un paciente activo.

Combina inasistencias sin justificar, intentos de contacto, estado de rescate,
teléfono faltante, meses en espera y días en lista. Sin ML: reglas simples y
explicables, cada una deja un "factor" legible para mostrar en pantalla.
"""

from .models import Paciente

ESTADOS_ACTIVOS = (Paciente.Estado.PENDIENTE, Paciente.Estado.RESCATE, Paciente.Estado.INGRESADO)

UMBRAL_ALTO = 50
UMBRAL_MEDIO = 28


def evaluar_riesgo(paciente, hoy):
    """Devuelve (score, nivel, factores) del paciente a la fecha `hoy`."""
    score = 0
    factores = []

    if paciente.n_inasistencias:
        score += min(paciente.n_inasistencias, 5) * 14
        factores.append(
            f"{paciente.n_inasistencias} inasistencia{'s' if paciente.n_inasistencias != 1 else ''} sin justificar"
        )
    if paciente.n_intentos_contacto:
        score += min(paciente.n_intentos_contacto, 4) * 7
        factores.append(
            f"{paciente.n_intentos_contacto} intento{'s' if paciente.n_intentos_contacto != 1 else ''} de contacto"
        )
    if paciente.estado == Paciente.Estado.RESCATE:
        score += 18
        factores.append("En rescate")
    if not (paciente.telefono or paciente.telefono_recados):
        score += 14
        factores.append("Sin teléfono")
    if paciente.n_meses_espera and paciente.n_meses_espera > 1:
        score += min(paciente.n_meses_espera, 6) * 3
        factores.append(f"{paciente.n_meses_espera} meses en espera")
    if paciente.fecha_derivacion:
        dias_lista = (hoy - paciente.fecha_derivacion).days
        if dias_lista > 0:
            # Antigüedad continua: a más tiempo esperando, más riesgo.
            score += min(dias_lista // 12, 40)
            if dias_lista >= 90:
                factores.append(f"{dias_lista} días en lista")

    score = min(score, 100)
    nivel = "ALTO" if score >= UMBRAL_ALTO else "MEDIO" if score >= UMBRAL_MEDIO else "BAJO"
    return score, nivel, factores
