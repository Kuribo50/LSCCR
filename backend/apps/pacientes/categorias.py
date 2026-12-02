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

import re
import unicodedata
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass

from django.db import transaction

from .models import CategoriaPaciente, DiagnosticoCatalogo, Paciente
from .services import ESTADOS_PROBLEMA_ABIERTOS, categoria_por_diagnostico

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


_MOTIVOS = {
    "REGLAS": "Coincidencia parcial con el diagnóstico (reglas)",
    "POR_DEFECTO": "Diagnóstico fuera de la tabla de categorías",
}
MOTIVO_CATEGORIA_GUARDADA = "La categoría guardada no coincide con el diagnóstico"


def categorias_ordenadas(filas) -> list:
    """Ordena objetos con atributo `categoria` según `ORDEN_CATEGORIAS` (las desconocidas, al final)."""

    def posicion(fila) -> int:
        try:
            return ORDEN_CATEGORIAS.index(fila.categoria)
        except ValueError:
            return len(ORDEN_CATEGORIAS)

    return sorted(filas, key=posicion)


def _categorias_derivadas(paciente: Paciente, catalogo: dict[str, str]) -> dict[str, tuple[bool, str]]:
    """`{categoría: (a_revisar, motivo)}` de las líneas del diagnóstico y de los problemas abiertos."""
    derivadas: dict[str, tuple[bool, str]] = {}

    def sumar(categoria: str, revisar: bool, motivo: str) -> None:
        previa = derivadas.get(categoria)
        if previa is None:
            derivadas[categoria] = (revisar, motivo)
        elif previa[0] and not revisar:
            # Si otra línea sí la confirma el catálogo, la categoría no queda a revisar.
            derivadas[categoria] = (False, "")

    for clasificacion in _clasificar_lineas(paciente.diagnostico, catalogo):
        if clasificacion.fuente == "VACIO":
            continue
        sumar(clasificacion.categoria, a_revisar(clasificacion), _MOTIVOS.get(clasificacion.fuente, ""))
    for problema in paciente.problemas.filter(estado__in=ESTADOS_PROBLEMA_ABIERTOS).exclude(
        categoria=_C.BORRADOR.value
    ):
        sumar(problema.categoria, False, "")
    return derivadas


_CATALOGO_EN_USO: ContextVar[dict[str, str] | None] = ContextVar("catalogo_en_uso", default=None)


@contextmanager
def catalogo_en_uso(catalogo: dict[str, str]):
    """Mientras dure el bloque, las sincronizaciones que no traen catálogo propio (por ejemplo las de
    las señales al crear problemas) usan este y no vuelven a leerlo de la base."""
    token = _CATALOGO_EN_USO.set(catalogo)
    try:
        yield catalogo
    finally:
        _CATALOGO_EN_USO.reset(token)


def sincronizar_pacientes(ids, catalogo: dict[str, str] | None = None) -> None:
    """Sincroniza las categorías de estos pacientes: para quien cambió el diagnóstico con `update()` o
    `bulk_update()` (que no pasan por las señales)."""
    ids = list(ids)
    if not ids:
        return
    if catalogo is None:
        catalogo = cargar_catalogo()
    for paciente in Paciente.objects.filter(pk__in=ids):
        sincronizar_categorias(paciente, catalogo)


def sincronizar_categorias(paciente: Paciente, catalogo: dict[str, str] | None = None) -> None:
    """Deja en `CategoriaPaciente` las categorías de los diagnósticos y problemas abiertos del paciente.

    Solo crea, actualiza y borra filas de origen DIAGNOSTICO; las PLANILLA y MANUAL no se tocan
    ni se duplican. Si la categoría principal guardada no sale del diagnóstico, se agrega como fila
    PLANILLA a revisar. Nunca modifica `Paciente.categoria`.
    """
    if catalogo is None:
        en_uso = _CATALOGO_EN_USO.get()
        catalogo = en_uso if en_uso is not None else cargar_catalogo()
    derivadas = _categorias_derivadas(paciente, catalogo)
    with transaction.atomic():
        principal = str(paciente.categoria)
        existentes = {fila.categoria: fila for fila in CategoriaPaciente.objects.filter(paciente=paciente)}
        for categoria, fila in list(existentes.items()):
            if (
                fila.origen == CategoriaPaciente.Origen.PLANILLA
                and fila.motivo == MOTIVO_CATEGORIA_GUARDADA
                and (categoria != principal or categoria in derivadas)
            ):
                fila.delete()
                del existentes[categoria]
        for categoria, (revisar, motivo) in derivadas.items():
            fila = existentes.get(categoria)
            if fila is None:
                CategoriaPaciente.objects.create(
                    paciente=paciente, categoria=categoria, origen=CategoriaPaciente.Origen.DIAGNOSTICO,
                    a_revisar=revisar, motivo=motivo,
                )
            elif fila.origen == CategoriaPaciente.Origen.DIAGNOSTICO and (fila.a_revisar, fila.motivo) != (revisar, motivo):
                CategoriaPaciente.objects.filter(pk=fila.pk).update(a_revisar=revisar, motivo=motivo)
        for categoria, fila in existentes.items():
            if fila.origen == CategoriaPaciente.Origen.DIAGNOSTICO and categoria not in derivadas:
                fila.delete()
        if principal not in {_C.BORRADOR.value, _C.MAS65.value} and principal not in derivadas and principal not in existentes:
            CategoriaPaciente.objects.create(
                paciente=paciente, categoria=principal, origen=CategoriaPaciente.Origen.PLANILLA,
                a_revisar=True, motivo=MOTIVO_CATEGORIA_GUARDADA,
            )


MOTIVO_AVISO_PLANILLA = "Aparece en varias hojas de la planilla"


def _nombres_de_categoria() -> dict[str, str]:
    """Nombre normalizado -> categoría: etiquetas actuales, hojas de la planilla y alias antiguos."""
    # "Mayor o igual 65" es un dato de edad y "No categorizado" no es una categoría que asignar.
    excluidas = {_C.MAS65.value, _C.BORRADOR.value}
    nombres = {
        normalizar_diagnostico(etiqueta): valor for valor, etiqueta in Paciente.Categoria.choices if valor not in excluidas
    }
    nombres.update(HOJA_A_CATEGORIA)
    nombres["OA MENOR 65"] = _C.OA_MENOS65.value
    return nombres


def categorias_del_aviso(texto) -> tuple[list[str], list[str]]:
    """Categorías que nombra el aviso "Aparece en varias categorías de la planilla (A, B): …".

    Devuelve (categorías reconocidas, sin repetir y en orden; nombres que no se reconocen).
    Sin ese aviso o sin la lista entre paréntesis devuelve ([], []).
    """
    texto = str(texto or "")
    if "varias categor" not in texto.lower():
        return [], []
    coincidencia = re.search(r"\(([^)]*)\)", texto)
    if not coincidencia:
        return [], []
    nombres = _nombres_de_categoria()
    reconocidas: list[str] = []
    desconocidas: list[str] = []
    for nombre in (parte.strip() for parte in coincidencia.group(1).split(",")):
        if not nombre:
            continue
        categoria = nombres.get(normalizar_diagnostico(nombre))
        if categoria is None:
            desconocidas.append(nombre)
        elif categoria not in reconocidas:
            reconocidas.append(categoria)
    return reconocidas, desconocidas
