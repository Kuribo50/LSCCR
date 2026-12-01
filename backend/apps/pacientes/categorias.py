"""Clasificación de diagnósticos en categorías clínicas.

La categoría de un paciente sale de su diagnóstico, no de su edad. Cada línea de un
diagnóstico se clasifica en tres capas:

1. `CATALOGO`: coincidencia exacta (sin tildes, mayúsculas ni espacios de más) con el
   catálogo editable `DiagnosticoCatalogo`, sembrado desde la hoja `CATEGORÍAS` de la
   planilla del equipo. Manda y no se marca.
2. `REGLAS`: reglas por palabras clave de `services.categoria_por_diagnostico`. Es una
   categoría provisoria: se marca "a revisar".
3. `POR_DEFECTO`: lo que ninguna reconoce va a Otros neuros, como dice la planilla, y se
   marca "a revisar". Una línea vacía queda `BORRADOR` (`VACIO`).
"""

import unicodedata
from dataclasses import dataclass

from .models import DiagnosticoCatalogo, Paciente
from .services import categoria_por_diagnostico

_C = Paciente.Categoria

# Orden de las categorías (el de las hojas de la planilla); "Mayor o igual 65" ya no es categoría.
ORDEN_CATEGORIAS: list[str] = [
    _C.AATT.value,
    _C.OA_MENOS65.value,
    _C.HOMBROS.value,
    _C.LUMBAGOS.value,
    _C.SDNT.value,
    _C.OTROS_NEUROS.value,
    _C.SDT.value,
    _C.NEURO_PRIORITARIOS.value,
    _C.DUPLA.value,
    _C.BORRADOR.value,
]

# Hojas de categoría de la planilla (claves normalizadas) -> categoría.
HOJA_A_CATEGORIA: dict[str, str] = {
    "AATT": _C.AATT.value,
    "ARTROSIS": _C.OA_MENOS65.value,
    "HOMBRO DOLOROSO": _C.HOMBROS.value,
    "LUMBAGOS": _C.LUMBAGOS.value,
    "SDNT": _C.SDNT.value,
    "OTROS NEUROMUSCULARES": _C.OTROS_NEUROS.value,
    "SDT": _C.SDT.value,
    "NEURO PRIORITARIOS": _C.NEURO_PRIORITARIOS.value,
}

FUENTES_RECONOCIDAS = {"CATALOGO", "REGLAS"}
FUENTES_A_REVISAR = {"REGLAS", "POR_DEFECTO"}


def normalizar_diagnostico(texto) -> str:
    """Mayúsculas, sin tildes y con espacios simples: para comparar diagnósticos."""
    sin_tildes = "".join(
        c for c in unicodedata.normalize("NFKD", str(texto or "")) if not unicodedata.combining(c)
    )
    return " ".join(sin_tildes.upper().split())


def cargar_catalogo() -> dict[str, str]:
    """`{diagnóstico normalizado: categoría}` de todo el catálogo (una consulta)."""
    return {
        normalizar_diagnostico(diagnostico): categoria
        for diagnostico, categoria in DiagnosticoCatalogo.objects.exclude(
            # "Mayor o igual 65" es un dato de edad y "No categorizado" no es una categoría que asignar.
            categoria__in=[_C.MAS65.value, _C.BORRADOR.value]
        ).values_list("diagnostico", "categoria")
    }


@dataclass(frozen=True)
class Clasificacion:
    texto: str
    categoria: str
    fuente: str  # "CATALOGO", "REGLAS", "POR_DEFECTO" o "VACIO"


def a_revisar(clasificacion: Clasificacion) -> bool:
    """Las categorías provisorias (reglas o por defecto) quedan para que el equipo las confirme."""
    return clasificacion.fuente in FUENTES_A_REVISAR


def clasificar_linea(texto: str, catalogo: dict[str, str] | None = None) -> Clasificacion:
    limpio = (texto or "").strip()
    if not limpio:
        return Clasificacion("", _C.BORRADOR.value, "VACIO")
    if catalogo is None:
        catalogo = cargar_catalogo()
    exacta = catalogo.get(normalizar_diagnostico(limpio))
    if exacta:
        return Clasificacion(limpio, exacta, "CATALOGO")
    por_reglas = categoria_por_diagnostico(limpio)
    if por_reglas != _C.BORRADOR:
        return Clasificacion(limpio, str(por_reglas), "REGLAS")
    return Clasificacion(limpio, _C.OTROS_NEUROS.value, "POR_DEFECTO")


def _clasificar_lineas(diagnostico: str, catalogo: dict[str, str] | None) -> list[Clasificacion]:
    if catalogo is None:
        catalogo = cargar_catalogo()
    lineas = [linea for linea in (diagnostico or "").splitlines() if linea.strip()]
    return [clasificar_linea(linea, catalogo) for linea in lineas]


def clasificar_diagnostico(diagnostico: str, catalogo: dict[str, str] | None = None) -> list[Clasificacion]:
    """Una clasificación por línea no vacía, en orden; si una categoría se repite queda la primera."""
    vistas: set[str] = set()
    resultado: list[Clasificacion] = []
    for clasificacion in _clasificar_lineas(diagnostico, catalogo):
        if clasificacion.categoria not in vistas:
            vistas.add(clasificacion.categoria)
            resultado.append(clasificacion)
    return resultado


def categoria_principal(diagnostico: str, catalogo: dict[str, str] | None = None) -> str | None:
    """Categoría de la primera línea que el catálogo o las reglas reconocen; None si ninguna."""
    for clasificacion in _clasificar_lineas(diagnostico, catalogo):
        if clasificacion.fuente in FUENTES_RECONOCIDAS:
            return clasificacion.categoria
    return None


def categorias_reconocidas(diagnostico: str, catalogo: dict[str, str] | None = None) -> list[str]:
    """Categorías de las líneas reconocidas por catálogo o reglas (no cuenta la de por defecto)."""
    categorias: list[str] = []
    for clasificacion in _clasificar_lineas(diagnostico, catalogo):
        if clasificacion.fuente in FUENTES_RECONOCIDAS and clasificacion.categoria not in categorias:
            categorias.append(clasificacion.categoria)
    return categorias


def leer_tabla_categorias(ruta: str) -> dict[str, str]:
    """Lee la hoja `CATEGORÍAS` de la planilla: `{diagnóstico normalizado: categoría}`.

    Las columnas son `DIAGNÓSTICO` y `HOJA DESTINO` (la hoja destino se traduce con
    `HOJA_A_CATEGORIA`). Una hoja destino desconocida o la falta de la hoja abortan.
    """
    from django.core.management.base import CommandError
    from openpyxl import load_workbook

    libro = load_workbook(ruta, read_only=True, data_only=True)
    try:
        hoja = next((h for h in libro.worksheets if normalizar_diagnostico(h.title).startswith("CATEGOR")), None)
        if hoja is None:
            raise CommandError("El archivo no tiene una hoja CATEGORÍAS.")
        filas = hoja.iter_rows(values_only=True)
        encabezado = [normalizar_diagnostico(celda) for celda in next(filas, ())]
        try:
            col_diagnostico = encabezado.index("DIAGNOSTICO")
            col_destino = encabezado.index("HOJA DESTINO")
        except ValueError:
            raise CommandError("La hoja CATEGORÍAS debe tener las columnas DIAGNÓSTICO y HOJA DESTINO.") from None
        tabla: dict[str, str] = {}
        desconocidas: set[str] = set()
        for fila in filas:
            diagnostico = normalizar_diagnostico(fila[col_diagnostico] if len(fila) > col_diagnostico else "")
            destino = normalizar_diagnostico(fila[col_destino] if len(fila) > col_destino else "")
            if not diagnostico or not destino:
                continue
            categoria = HOJA_A_CATEGORIA.get(destino)
            if categoria is None:
                desconocidas.add(destino)
                continue
            tabla[diagnostico] = categoria
    finally:
        libro.close()
    if desconocidas:
        raise CommandError("Hoja destino desconocida en la tabla: " + ", ".join(sorted(desconocidas)))
    return tabla
