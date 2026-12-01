from datetime import date, datetime
import re
import unicodedata
import uuid

from django.utils import timezone
from openpyxl import load_workbook

from apps.pacientes.categorias import FUENTES_RECONOCIDAS, cargar_catalogo, clasificar_diagnostico
from apps.pacientes.models import Paciente
from apps.pacientes.services import categoria_por_diagnostico, prioridad_normalizada
from apps.pacientes.telefonos import normalizar_telefono
from apps.usuarios.models import Usuario

from .models import HistoricoPaciente
from .sectorizacion import sectores_desde_codigo

CENTROS_VALIDOS = {
    "CAR", "CST", "CCEQ", "CCE", "CES", "HT", "HH", "TMT", "FST",
    "HLH", "TMT HT", "FST HT", "CEQ", "CESFAM", "CECOSF", "SANTO",
}

MESES_IGNORAR = {
    "LISTAS", "INSTRUCCIONES", "REVISION", "REVISIÓN", "RESUMEN",
    "BORRADOR", "BORRADOR2", "ASIGNADOS",
}
MESES_VALIDOS = {
    "ENERO", "FEBRERO", "MARZO", "ABRIL", "MAYO", "JUNIO",
    "JULIO", "AGOSTO", "SEPTIEMBRE", "OCTUBRE", "NOVIEMBRE", "DICIEMBRE",
}

MESES_NUM = {
    "ENERO": 1, "FEBRERO": 2, "MARZO": 3, "ABRIL": 4,
    "MAYO": 5, "JUNIO": 6, "JULIO": 7, "AGOSTO": 8,
    "SEPTIEMBRE": 9, "OCTUBRE": 10, "NOVIEMBRE": 11, "DICIEMBRE": 12,
}

# Alias normalizados para la deteccion dinamica de columnas.
# IMPORTANTE: Las listas van de mas especifico a mas generico. Se usa
# coincidencia exacta para evitar que columnas parecidas se asignen mal.
COLUMN_ALIASES: dict[str, list[str]] = {
    "fecha":        ["FECHA DERIV", "FECHA DERIV.", "FECHA DERIVACION",
                     "F DERIVACION", "FECHA"],
    "nombre":       ["NOMBRE", "NOMBRE COMPLETO", "PACIENTE", "NOMBRES Y APELLIDOS"],
    "rut":          ["RUT", "RUT PACIENTE", "RUN"],
    "edad":         ["EDAD", "EDAD ANOS", "ANOS"],
    "desde":        ["PERCÁPITA / DESDE", "PERCAPITA / DESDE", "PERCAPITA/DESDE",
                     "PERCAPITA DESDE", "DESDE", "PERCAPITA", "CENTRO ORIGEN"],
    "sector_oficial": [
        "SECTOR OFICIAL", "SECTOR ORIGEN", "SECTOR TERRITORIAL", "TERRITORIO",
    ],
    "sector_cesfam": [
        "SECTOR", "Sector", "SectorCesfam", "SECTOCESFAM", "SECTOR CESFAM", "SECTOR/CESFAM",
        "CLASIFICACION CESFAM", "CLASIFICACIÓN CESFAM", "COLOR CESFAM",
    ],
    "diagnostico":  ["DIAGNÓSTICO", "DIAGNOSTICO MEDICO", "DIAGNOSTICO", "DX"],
    "profesional":  ["PROFESIONAL DERIVADO", "PROFESIONAL DERIVACION", "PROFESIONAL",
                     "PROF DERIVADO", "KINESIOLOGO"],
    "prioridad":    ["PRIORIDAD", "GRADO PRIORIDAD", "GRADO DE PRIORIDAD", "GRADO"],
    "mayor_60":     [
        "≥60", "≥ 60", ">= 60", ">=60", ">60", "60", "MAYOR 60",
        "MAYOR60", "MAYOR O IGUAL 60", "MAYOR O IGUAL A 60",
    ],
    "observaciones":["OBSERVACIONES", "OBJETIVOS DEL TRATAMIENTO OBSERVACIONES",
                     "OBJETIVOS DEL TRATAMIENTO (OBSERVACIONES)",
                     "OBJETIVOS DEL TRATAMIENTO", "OBS", "COMENTARIOS", "NOTAS"],
    "kine_asignado": [
        "KINE ASIGNADO", "KINESIOLOGO ASIGNADO", "KINESIÓLOGO ASIGNADO",
        "PROFESIONAL ASIGNADO", "RESPONSABLE CCR", "RESPONSABLE", "KINE",
    ],
    "estado_sugerido": ["ESTADO SUGERIDO", "ESTADO", "SITUACION", "SITUACIÓN"],
    "recepcion_original": [
        "RECEPCION ORIGINAL", "RECEPCIÓN ORIGINAL", "RECEPCION", "RECEPCIÓN",
        "TOMADO POR", "INGRESA",
    ],
    "categoria_excel": [
        "CATEGORIA", "CATEGORÍA", "CATEGORIA CCR", "CATEGORÍA CCR",
        "TIPO CATEGORIA", "TIPO CATEGORÍA",
    ],
    "asignado_historico": [
        "ASIGNADO HISTORICO", "ASIGNADO HISTÓRICO", "PREORDEN",
        "PREORDEN HISTORICO", "PREORDEN HISTÓRICO",
    ],
    # Opcionales: las planillas actuales no los traen, pero si vienen se cargan.
    "telefono": [
        "TELEFONO", "TELÉFONO", "FONO", "CELULAR", "MOVIL", "MÓVIL",
        "TELEFONO PACIENTE", "TELÉFONO PACIENTE", "FONO PACIENTE",
        "TELEFONO CONTACTO", "TELÉFONO CONTACTO", "FONO CONTACTO",
        "TELEFONO 1", "TELÉFONO 1", "FONO 1",
    ],
    "telefono_recados": [
        "TELEFONO RECADOS", "TELÉFONO RECADOS", "FONO RECADOS", "RECADOS",
        "TELEFONO 2", "TELÉFONO 2", "FONO 2",
        "TELEFONO ALTERNATIVO", "TELÉFONO ALTERNATIVO", "OTRO TELEFONO", "OTRO TELÉFONO",
    ],
}

KINES_ACTIVOS_CCR: dict[str, list[str]] = {
    "Mane Sáez": ["MANE", "MANE SAEZ", "MANE SÁEZ", "MARÍA ELENA SAEZ", "MARIA ELENA SAEZ", "M. SAEZ"],
    "Sebastián Campos": [
        "SEBA C", "SEBA CA", "SEBA CAMPOS", "SEBASTIAN CAMPOS", "SEBASTIÁN CAMPOS",
        "INGRESA SEBA CAMPOS", "S. CAMPOS", "SC", "S C", "S.C",
    ],
    "Sebastián Salgado": [
        "SEBA SALGADO", "SEBASTIAN SALGADO", "SEBASTIÁN SALGADO", "SEBA SA", "S. SALGADO",
        "SS", "S S", "S.S",
    ],
    "Pilar Alarcón": ["PILAR", "PILAR ALARCON", "PILAR ALARCÓN", "P. ALARCON", "P. ALARCÓN"],
    "Karen Torres": ["KAREN", "KAREN TORRES", "K. TORRES", "K T", "K.T", "KT"],
}

KINES_NO_ACTIVOS = {
    "BENJA": "Benja",
    "BENJAMIN": "Benjamín",
    "BENJAMÍN": "Benjamín",
    "MARIA IGNACIA": "María Ignacia",
    "MARÍA IGNACIA": "María Ignacia",
    "MA IGNACIA": "María Ignacia",
    "M° IGNACIA": "María Ignacia",
    "M IGNACIA": "María Ignacia",
}

ESTADOS_SUGERIDOS_VALIDOS = {valor for valor, _label in Paciente.Estado.choices}

MOTIVOS_REVISION_BLOQUEANTE: tuple[tuple[str, str], ...] = (
    ("FALLECID", "Paciente marcado como fallecido."),
    ("RECHAZA", "Paciente marcado como rechaza atención."),
    ("NO ACEPTA", "Paciente marcado como rechaza atención."),
    ("YA RESUELTO", "Paciente posiblemente ya resuelto."),
    ("RESUELTO", "Paciente posiblemente ya resuelto."),
    ("ATENDIDO FUERA", "Paciente atendido fuera del flujo normal."),
    ("ATENCION EXTERNA", "Paciente atendido fuera del flujo normal."),
    ("ATENCIÓN EXTERNA", "Paciente atendido fuera del flujo normal."),
    ("PARTICULAR", "Paciente atendido fuera del flujo normal."),
)


def _cs(valor) -> str:
    if valor is None:
        return ""
    return re.sub(r"[\s\t]+", " ", str(valor)).strip()


def _normalizar(valor: str) -> str:
    texto = _cs(valor).upper()
    sin_tildes = "".join(
        c for c in unicodedata.normalize("NFD", texto)
        if unicodedata.category(c) != "Mn"
    )
    # Remover puntuación al inicio/final para que "FECHA DERIV." == "FECHA DERIV"
    sin_puntuacion = re.sub(r"^[.\-_/\s]+|[.\-_/\s]+$", "", sin_tildes)
    return " ".join(sin_puntuacion.split())


normalizar_texto = _normalizar


def _normalizar_rut(valor: str) -> str:
    return re.sub(r"[^0-9Kk]", "", valor or "").upper().strip()


def _normalizar_nombre_paciente(valor: str) -> str:
    return " ".join(_cs(valor).split()).upper()


def _normalizar_percapita(valor: str) -> str:
    limpio = _cs(valor)
    normalizado = _normalizar(limpio)
    if not normalizado:
        return ""
    centros = {
        "CAR": "CESFAM DR. ALBERTO REYES",
        "CESFAM": "CESFAM DR. ALBERTO REYES",
        "ALBERTO REYES": "CESFAM DR. ALBERTO REYES",
        "CESFAM DR ALBERTO REYES": "CESFAM DR. ALBERTO REYES",
        "CESFAM DR. ALBERTO REYES": "CESFAM DR. ALBERTO REYES",
        "DR ALBERTO REYES": "CESFAM DR. ALBERTO REYES",
        "DR. ALBERTO REYES": "CESFAM DR. ALBERTO REYES",
        "HT": "HOSPITAL DE TOMÉ",
        "HOSPITAL DE TOME": "HOSPITAL DE TOMÉ",
        "HOSPITAL DE TOMÉ": "HOSPITAL DE TOMÉ",
        "HH": "HOSPITAL HIGUERAS",
        "HLH": "HOSPITAL HIGUERAS",
        "HOSPITAL HIGUERAS": "HOSPITAL HIGUERAS",
        "HOSPITAL LAS HIGUERAS": "HOSPITAL HIGUERAS",
        "HPL": "HOSPITAL PENCO LIRQUÉN",
        "HOSPITAL PENCO LIRQUEN": "HOSPITAL PENCO LIRQUÉN",
        "FST": "FST",
        "FST HT": "FST HT",
        "TMT": "TMT",
        "TMT HT": "TMT HT",
        "CERRO ESTANQUE": "CECOSF CERRO ESTANQUE",
        "CECOSF CERRO ESTANQUE": "CECOSF CERRO ESTANQUE",
        "CCE": "CECOSF CERRO ESTANQUE",
        "CCEC": "CECOSF CERRO ESTANQUE",
        "FCE": "CECOSF CERRO ESTANQUE",
        "EL SANTO": "CECOSF EL SANTO",
        "CECOSF EL SANTO": "CECOSF EL SANTO",
        "CES": "CECOSF EL SANTO",
        "FET": "CECOSF EL SANTO",
    }
    return centros.get(normalizado, limpio)


def _normalizar_sector_oficial(valor: str) -> str:
    return _normalizar(valor)


def _normalizar_sector_cesfam(valor: str) -> tuple[str, str]:
    normalizado = _normalizar(valor)
    if not normalizado or normalizado in {"SIN SECTOR", "NO ENCONTRADO", "NO IDENTIFICADO", "NO IDENTIFICABLE"}:
        return "NO IDENTIFICABLE", "Sector vacío o no identificable."
    mapping = {
        "AZUL": "AZUL",
        "SECTOR AZUL": "AZUL",
        "ROJO": "ROJO",
        "SECTOR ROJO": "ROJO",
        "VERDE": "VERDE",
        "SECTOR VERDE": "VERDE",
        "HT": "HOSPITAL DE TOMÉ",
        "HOSPITAL DE TOME": "HOSPITAL DE TOMÉ",
        "HOSPITAL DE TOMÉ": "HOSPITAL DE TOMÉ",
        "HH": "HOSPITAL HIGUERAS",
        "HLH": "HOSPITAL HIGUERAS",
        "HOSPITAL HIGUERAS": "HOSPITAL HIGUERAS",
        "HOSPITAL LAS HIGUERAS": "HOSPITAL HIGUERAS",
        "HPL": "HOSPITAL PENCO LIRQUÉN",
        "HOSPITAL PENCO LIRQUEN": "HOSPITAL PENCO LIRQUÉN",
        "FST": "FST",
        "FST HT": "FST HT",
        "TMT": "TMT",
        "TMT HT": "TMT HT",
        "CERRO ESTANQUE": "CECOSF CERRO ESTANQUE",
        "CECOSF CERRO ESTANQUE": "CECOSF CERRO ESTANQUE",
        "CCE": "CECOSF CERRO ESTANQUE",
        "CCEC": "CECOSF CERRO ESTANQUE",
        "FCE": "CECOSF CERRO ESTANQUE",
        "EL SANTO": "CECOSF EL SANTO",
        "CECOSF EL SANTO": "CECOSF EL SANTO",
        "CES": "CECOSF EL SANTO",
        "FET": "CECOSF EL SANTO",
    }
    return mapping.get(normalizado, normalizado), ""


# "Mayor o igual 65" es un dato de edad, no una categoría: una planilla que lo traiga en la
# columna de categoría se trata como si no trajera ninguna.
VALORES_DE_EDAD_COMO_CATEGORIA = {"MAS65", "MAYOR_65", "MAYOR_O_IGUAL_65", ">=65"}


def _categoria_calculada(diagnostico: str, catalogo: dict[str, str] | None) -> str:
    """Categoría de la primera línea del diagnóstico que el catálogo o las reglas reconocen."""
    for clasificacion in clasificar_diagnostico(diagnostico, catalogo):
        if clasificacion.fuente in FUENTES_RECONOCIDAS:
            return clasificacion.categoria
    return Paciente.Categoria.BORRADOR


def _normalizar_categoria_excel(
    valor: str, diagnostico: str, edad: int = 0, catalogo: dict[str, str] | None = None
) -> tuple[str, str]:
    """Categoría de la fila: la de la planilla si es válida, si no la del diagnóstico. `edad` está obsoleto."""
    normalizada = _normalizar(valor).replace(" ", "_")
    if catalogo is None:
        catalogo = cargar_catalogo()
    calculada = _categoria_calculada(diagnostico, catalogo)
    if not normalizada or normalizada in VALORES_DE_EDAD_COMO_CATEGORIA:
        return calculada, ""

    mapping = {
        "BORRADOR": Paciente.Categoria.BORRADOR,
        "NO_CATEGORIZADO": Paciente.Categoria.BORRADOR,
        "SIN_CATEGORIA": Paciente.Categoria.BORRADOR,
        "OA_MENOS65": Paciente.Categoria.OA_MENOS65,
        "OA_MENOS_65": Paciente.Categoria.OA_MENOS65,
        "OSTEOARTROSIS_MENOR_65": Paciente.Categoria.OA_MENOS65,
        "HOMBROS": Paciente.Categoria.HOMBROS,
        "HOMBRO": Paciente.Categoria.HOMBROS,
        "LUMBAGOS": Paciente.Categoria.LUMBAGOS,
        "LUMBAGO": Paciente.Categoria.LUMBAGOS,
        "COLUMNA": Paciente.Categoria.LUMBAGOS,
        "SDNT": Paciente.Categoria.SDNT,
        "SDT": Paciente.Categoria.SDT,
        "OTROS_NEUROS": Paciente.Categoria.OTROS_NEUROS,
        "NEUROLOGICO": Paciente.Categoria.OTROS_NEUROS,
        "NEUROLÓGICO": Paciente.Categoria.OTROS_NEUROS,
        "AATT": Paciente.Categoria.AATT,
        "ACCIDENTE_TRABAJO": Paciente.Categoria.AATT,
        "DUPLA": Paciente.Categoria.DUPLA,
        # Nombres de las hojas de categoría de la planilla del equipo.
        "ARTROSIS": Paciente.Categoria.OA_MENOS65,
        "HOMBRO_DOLOROSO": Paciente.Categoria.HOMBROS,
        "OTROS_NEUROMUSCULARES": Paciente.Categoria.OTROS_NEUROS,
        "NEURO_PRIORITARIOS": Paciente.Categoria.NEURO_PRIORITARIOS,
        "NEURO_PRIORITARIO": Paciente.Categoria.NEURO_PRIORITARIOS,
    }
    categoria = mapping.get(normalizada)
    if categoria:
        return categoria, ""
    return calculada, f"Categoría inválida: {valor}. Se calculó automáticamente."


def _leer_celda(ws, row_idx: int, columnas: dict, campo: str) -> str:
    if campo not in columnas:
        return ""
    return _cs(ws.cell(row_idx, columnas[campo]).value)


def _contiene_alias(texto_norm: str, alias: str) -> bool:
    alias_norm = _normalizar(alias)
    if not alias_norm:
        return False
    patron = rf"(?<![A-Z0-9]){re.escape(alias_norm)}(?![A-Z0-9])"
    return bool(re.search(patron, texto_norm))


def _usuarios_activos_kine_por_canonico() -> dict[str, Usuario]:
    usuarios = Usuario.objects.filter(rol=Usuario.Rol.KINE, is_active=True)
    indice: dict[str, Usuario] = {}
    for usuario in usuarios:
        nombre_norm = _normalizar(usuario.nombre)
        for canonico, aliases in KINES_ACTIVOS_CCR.items():
            posibles = [canonico, *aliases]
            if any(_normalizar(alias) == nombre_norm for alias in posibles):
                indice.setdefault(canonico, usuario)
    return indice


def _detectar_kines_en_texto(texto: str) -> tuple[set[str], set[str]]:
    texto_norm = _normalizar(texto)
    activos: set[str] = set()
    no_activos: set[str] = set()
    if not texto_norm:
        return activos, no_activos

    for canonico, aliases in KINES_ACTIVOS_CCR.items():
        if any(_contiene_alias(texto_norm, alias) for alias in aliases):
            activos.add(canonico)

    for alias, label in KINES_NO_ACTIVOS.items():
        if _contiene_alias(texto_norm, alias):
            no_activos.add(label)

    return activos, no_activos


def _resolver_kine(
    *,
    valores_explicitos: list[tuple[str, str]],
    usuarios_kine: dict[str, Usuario],
) -> dict:
    fuentes = [(fuente, valor) for fuente, valor in valores_explicitos if valor]
    fuentes_busqueda = fuentes

    detectados_activos: set[str] = set()
    detectados_no_activos: set[str] = set()
    fuente_detectada = ""
    for fuente, valor in fuentes_busqueda:
        activos, no_activos = _detectar_kines_en_texto(valor)
        if activos or no_activos:
            fuente_detectada = fuente_detectada or fuente
        detectados_activos.update(activos)
        detectados_no_activos.update(no_activos)

    total_detectados = len(detectados_activos) + len(detectados_no_activos)
    if total_detectados > 1:
        nombres = sorted([*detectados_activos, *detectados_no_activos])
        return {
            "usuario": None,
            "kine_detectado": ", ".join(nombres),
            "fuente": fuente_detectada,
            "motivo_revision": "Kine ambiguo detectado: " + ", ".join(nombres),
        }

    if detectados_no_activos:
        nombre = next(iter(detectados_no_activos))
        return {
            "usuario": None,
            "kine_detectado": nombre,
            "fuente": fuente_detectada,
            "motivo_revision": f"Kine no activo detectado: {nombre}.",
        }

    if detectados_activos:
        canonico = next(iter(detectados_activos))
        usuario = usuarios_kine.get(canonico)
        if usuario:
            return {
                "usuario": usuario,
                "kine_detectado": usuario.nombre,
                "fuente": fuente_detectada,
                "motivo_revision": "",
            }
        return {
            "usuario": None,
            "kine_detectado": canonico,
            "fuente": fuente_detectada,
            "motivo_revision": f"Kine CCR detectado pero no existe como usuario activo: {canonico}.",
        }

    for fuente, valor in fuentes:
        valor_norm = _normalizar(valor)
        if valor_norm in {
            "SIN", "SIN ASIGNAR", "NO", "N/A", "NA", "PENDIENTE", "S/R",
            "N C", "NC", "RESCATE", "ATENCIONES HT", "FALLECIDO",
        }:
            continue
        if valor_norm.startswith("NSP") and not _detectar_kines_en_texto(valor)[0]:
            continue
        if valor_norm and valor_norm not in {"SIN", "SIN ASIGNAR", "NO", "N/A", "NA", "PENDIENTE", "S/R"}:
            return {
                "usuario": None,
                "kine_detectado": valor,
                "fuente": fuente,
                "motivo_revision": f"Kine no confirmado detectado: {valor}.",
            }

    return {"usuario": None, "kine_detectado": "", "fuente": "", "motivo_revision": ""}


def _normalizar_estado_sugerido(valor: str) -> tuple[str, str]:
    estado = _normalizar(valor).replace(" ", "_")
    if not estado:
        return Paciente.Estado.PENDIENTE, ""
    if estado in ESTADOS_SUGERIDOS_VALIDOS:
        return estado, ""
    return Paciente.Estado.PENDIENTE, f"Estado sugerido inválido: {valor}."


def _normalizar_asignado_historico(valor: str) -> bool:
    return _normalizar(valor) in {"SI", "S", "1", "TRUE", "X"}


def _motivos_revision_bloqueante(*valores: str) -> list[str]:
    texto = _normalizar(" ".join(valor for valor in valores if valor))
    motivos: list[str] = []
    for marcador, motivo in MOTIVOS_REVISION_BLOQUEANTE:
        if _normalizar(marcador) in texto and motivo not in motivos:
            motivos.append(motivo)
    return motivos


def _armar_observaciones(
    *,
    base: str,
    sector_oficial: str,
    sector_cesfam: str,
    recepcion_original: str,
    kine_detectado: str,
    estado_sugerido: str,
    categoria: str,
    motivos_revision: list[str],
    asignado_historico: bool = False,
) -> str:
    partes: list[str] = []
    if base:
        partes.append(f"Observación original: {base}")
    if sector_oficial:
        partes.append(f"Sector territorial: {sector_oficial}")
    if sector_cesfam:
        partes.append(f"Sector: {sector_cesfam}")
    if recepcion_original:
        partes.append(f"Recepción original: {recepcion_original}")
    if kine_detectado:
        partes.append(f"Responsable detectado: {kine_detectado}")
    if estado_sugerido:
        partes.append(f"Estado sugerido: {estado_sugerido}")
    if categoria:
        partes.append(f"Categoría: {categoria}")
    if asignado_historico:
        partes.append("Registro incluido en preorden histórico CCR")
    if motivos_revision:
        partes.append("Revisión: " + " ".join(motivos_revision))
    return ". ".join(partes) if partes else ""


def _parsear_fecha(valor):
    if isinstance(valor, datetime):
        return valor.date()
    if isinstance(valor, date):
        return valor
    if valor is None:
        return None

    texto = str(valor).strip()
    # Buscar primero formato con año de 4 dígitos
    match4 = re.search(r"(\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{4}-\d{1,2}-\d{1,2})", texto)
    if match4:
        texto = match4.group(1)
        for fmt in ("%d.%m.%Y", "%d/%m/%Y", "%Y-%m-%d", "%d-%m-%Y"):
            try:
                return datetime.strptime(texto, fmt).date()
            except ValueError:
                continue
        # Excel con configuracion regional de EE.UU. guarda texto mes/dia/año
        # (ej: '3/27/2026'). Solo se acepta si dia/mes no calza (dia > 12),
        # asi las fechas ambiguas siguen leyendose como dia/mes.
        for fmt in ("%m/%d/%Y", "%m-%d-%Y", "%m.%d.%Y"):
            try:
                return datetime.strptime(texto, fmt).date()
            except ValueError:
                continue

    # Buscar formato con año de 2 dígitos (ej: 30-09-24)
    match2 = re.search(r"(\d{1,2}[./-]\d{1,2}[./-]\d{2})$", texto)
    if match2:
        texto2 = match2.group(1)
        for fmt in ("%d.%m.%y", "%d/%m/%y", "%d-%m-%y"):
            try:
                return datetime.strptime(texto2, fmt).date()
            except ValueError:
                continue

    for fmt in ("%d.%m.%Y", "%d/%m/%Y", "%Y-%m-%d", "%d-%m-%Y", "%d.%m.%y", "%d/%m/%y", "%d-%m-%y"):
        try:
            return datetime.strptime(texto, fmt).date()
        except ValueError:
            continue

    try:
        numero = float(texto)
        from openpyxl.utils.datetime import from_excel
        convertido = from_excel(numero)
        if isinstance(convertido, datetime):
            return convertido.date()
        if isinstance(convertido, date):
            return convertido
    except Exception:
        pass

    return None


def _mes_desde_hoja(sheet_name: str) -> str | None:
    nombre = _normalizar(sheet_name)
    for mes in MESES_VALIDOS:
        if re.search(rf"\b{re.escape(mes)}\b", nombre):
            return mes
    return None


def _detectar_columnas_dinamicas(ws) -> dict[str, int] | None:
    """
    Busca en las primeras filas de la hoja encabezados reconocibles, incluso cuando
    vienen repartidos en dos filas como las planillas "Derivaciones CCR",
    y devuelve un mapeo campo->número_de_columna (1-indexed).
    Usa coincidencia EXACTA con los aliases normalizados para evitar falsos positivos.
    Devuelve None si no puede identificar las columnas mínimas.
    """
    # Pre-normalizar todos los aliases
    aliases_norm: dict[str, list[str]] = {
        field: [_normalizar(a) for a in aliases]
        for field, aliases in COLUMN_ALIASES.items()
    }

    max_col = min(max(ws.max_column, 22), 80)
    filas_normalizadas: dict[int, dict[int, str]] = {}

    for row_idx in range(1, min(ws.max_row, 12) + 1):
        row_vals: dict[int, str] = {}
        all_empty = True
        for col in range(1, max_col + 1):
            raw = ws.cell(row_idx, col).value
            if raw is not None:
                all_empty = False
            norm = _normalizar(_cs(raw))
            row_vals[col] = norm

        if not all_empty:
            filas_normalizadas[row_idx] = row_vals

    for row_idx in sorted(filas_normalizadas):
        for span in (1, 2, 3):
            rows = [
                filas_normalizadas.get(idx, {})
                for idx in range(row_idx, row_idx + span)
            ]
            if not any(rows):
                continue

            mapping: dict[str, int] = {}
            for field, norm_aliases in aliases_norm.items():
                for row_vals in rows:
                    for col, cell_norm in row_vals.items():
                        if not cell_norm:
                            continue
                        # Coincidencia EXACTA: la celda normalizada debe estar en los aliases
                        if cell_norm in norm_aliases:
                            if field not in mapping:
                                mapping[field] = col
                            break
                    if field in mapping:
                        break

            # Necesitamos al menos nombre, rut y diagnóstico para considerar válida la hoja
            if all(k in mapping for k in ("nombre", "rut", "diagnostico")):
                return {"header_row": row_idx + span - 1, **mapping}

    return None


def _dup_key(rut: str, fecha_derivacion: date, diagnostico: str) -> tuple[str, date, str]:
    return (rut, fecha_derivacion, (diagnostico or "").upper().strip())


def _fecha_preview(fecha_derivacion: date | None) -> str:
    return fecha_derivacion.strftime("%d/%m/%Y") if fecha_derivacion else ""


def _periodo_preview(fecha_derivacion: date | None) -> str | None:
    return fecha_derivacion.strftime("%Y-%m") if fecha_derivacion else None


def _valor_preview(valor) -> str:
    if valor is None:
        return ""
    if isinstance(valor, datetime):
        return valor.strftime("%d/%m/%Y")
    if isinstance(valor, date):
        return valor.strftime("%d/%m/%Y")
    return str(valor).strip()


def _registro_preview(
    *,
    hoja: str,
    fila: int,
    nombre: str,
    rut: str,
    fecha_derivacion: date | None,
    edad: int,
    diagnostico: str,
    prioridad: str,
    percapita_desde: str,
    sector_oficial: str,
    sector_cesfam: str,
    profesional: str,
    observaciones: str,
    mayor_60: bool,
    categoria: str,
    kine_asignado: str = "",
    estado_sugerido: str = "",
    recepcion_original: str = "",
    asignado_historico: bool = False,
    motivo_revision: str = "",
    advertencias: list[str] | None = None,
    es_duplicado: bool = False,
    error: str = "",
    telefono: str = "",
    telefono_recados: str = "",
) -> dict:
    """Construye la fila que ve el frontend antes de importar.

    `tipo_revision` es la llave operativa que luego decide si se guarda una
    observacion en ImportacionMensual: ERROR, ADVERTENCIA o RECURRENTE.
    """
    advertencias = advertencias or []
    if error:
        estado = "ERROR"
        tipo_revision = "ERROR"
    elif es_duplicado:
        estado = "DUPLICADO"
        tipo_revision = "RECURRENTE"
    elif motivo_revision or advertencias:
        estado = "REVISION"
        tipo_revision = "ADVERTENCIA"
    else:
        estado = "OK"
        tipo_revision = ""

    return {
        "hoja": hoja,
        "fila": fila,
        "nombre": nombre,
        "rut": rut,
        "fecha_derivacion": _fecha_preview(fecha_derivacion),
        "edad": edad,
        "diagnostico": diagnostico,
        "prioridad": prioridad,
        "percapita_desde": percapita_desde,
        "sector_oficial": sector_oficial,
        "sector_cesfam": sector_cesfam,
        "profesional": profesional,
        "observaciones": observaciones,
        "mayor_60": mayor_60,
        "categoria": categoria,
        "kine_asignado": kine_asignado,
        "estado_sugerido": estado_sugerido,
        "recepcion_original": recepcion_original,
        "asignado_historico": asignado_historico,
        "motivo_revision": motivo_revision,
        "advertencias": advertencias,
        "es_duplicado": es_duplicado,
        "telefono": telefono,
        "telefono_recados": telefono_recados,
        "estado": estado,
        "error": error,
        "tipo_revision": tipo_revision,
    }


def _historicos_de_la_hoja(ws, columnas: dict, header_row: int) -> dict[str, HistoricoPaciente]:
    """Histórico de Tomé de los RUT de la hoja, en una sola consulta por tandas."""
    if "rut" not in columnas:
        return {}
    ruts = {
        _normalizar_rut(_leer_celda(ws, fila, columnas, "rut"))
        for fila in range(header_row + 1, ws.max_row + 1)
    }
    ruts.discard("")
    ruts_lista = sorted(ruts)
    encontrados: dict[str, HistoricoPaciente] = {}
    for i in range(0, len(ruts_lista), 500):
        for h in HistoricoPaciente.objects.filter(rut__in=ruts_lista[i : i + 500]):
            encontrados[h.rut] = h
    return encontrados


def _procesar_hoja(
    ws,
    sheet_name: str,
    columnas: dict,
    header_row: int,
    existentes: set,
    ruts_existentes: set,
    ruts_vistos_importacion: set,
    duplicados_vistos: set,
    usuarios_kine: dict[str, Usuario],
    mes_objetivo: int | None = None,
    anio_objetivo: int | None = None,
    catalogo: dict[str, str] | None = None,
) -> dict:
    """
    Procesa filas de una hoja usando el mapeo dinámico de columnas.
    Retorna dict con registros, pacientes_a_crear, errores, total, duplicados, fechas.
    """
    registros = []
    pacientes_a_crear = []
    errores = []
    total = 0
    duplicados = 0
    fechas_hoja: list[date] = []

    campos_lectura = [
        "fecha", "nombre", "rut", "edad", "desde", "sector_oficial", "sector_cesfam",
        "diagnostico", "profesional",
        "prioridad", "mayor_60", "observaciones", "kine_asignado",
        "estado_sugerido", "recepcion_original", "categoria_excel", "asignado_historico",
    ]

    historicos = _historicos_de_la_hoja(ws, columnas, header_row)

    for row_idx in range(header_row + 1, ws.max_row + 1):
        valores = {campo: _leer_celda(ws, row_idx, columnas, campo) for campo in campos_lectura}
        if not any(valores.values()):
            continue

        nombre = _normalizar_nombre_paciente(valores["nombre"])
        rut = _normalizar_rut(valores["rut"])
        diagnostico = _cs(valores["diagnostico"])
        profesional = _cs(valores["profesional"])
        prioridad = prioridad_normalizada(valores["prioridad"] or "")
        observaciones_base = _cs(valores["observaciones"])
        desde = _normalizar_percapita(valores["desde"])
        # Sector oficial y SectorCesfam son campos distintos. En formato legacy
        # `DESDE` puede poblar SectorCesfam, pero no debe inventar sector oficial.
        sector_oficial = _normalizar_sector_oficial(valores["sector_oficial"])
        sector_cesfam, sector_cesfam_motivo = _normalizar_sector_cesfam(valores["sector_cesfam"])
        if not valores["sector_cesfam"] and desde:
            sector_cesfam = desde
            sector_cesfam_motivo = ""
        # Autocompletado: lo que la planilla no trae (sector y territorio) se toma del
        # histórico de Tomé por RUT. Lo escrito en la planilla siempre manda.
        historico = historicos.get(rut)
        if historico:
            sectores = sectores_desde_codigo(historico.codigo_sector, historico.sector)
            if not sector_oficial and sectores["sector_oficial"]:
                sector_oficial = _normalizar_sector_oficial(sectores["sector_oficial"])
            if not valores["sector_cesfam"] and sectores["sector_cesfam"]:
                sector_cesfam = sectores["sector_cesfam"]
                sector_cesfam_motivo = ""
        recepcion_original = _cs(valores["recepcion_original"])
        categoria_excel = _cs(valores["categoria_excel"])
        asignado_historico = _normalizar_asignado_historico(valores["asignado_historico"])
        estado_sugerido_raw = _cs(valores["estado_sugerido"])
        estado_sugerido, estado_motivo = _normalizar_estado_sugerido(estado_sugerido_raw)
        # Valor crudo: Excel guarda los números como float (912345678.0).
        telefono = normalizar_telefono(ws.cell(row_idx, columnas["telefono"]).value) if "telefono" in columnas else ""
        telefono_recados = (
            normalizar_telefono(ws.cell(row_idx, columnas["telefono_recados"]).value)
            if "telefono_recados" in columnas else ""
        )
        if telefono_recados == telefono:
            telefono_recados = ""
        fecha_derivacion = None
        edad = 0
        mayor_60 = False
        categoria = categoria_por_diagnostico(diagnostico, 0)
        motivos_revision: list[str] = []

        nombre_norm = _normalizar(nombre)
        if nombre_norm in {"NOMBRE", "N°", "NOMBRE COMPLETO", "PACIENTE"}:
            continue

        total += 1

        try:
            if not nombre:
                raise ValueError("Nombre vacío")
            if not rut:
                raise ValueError("RUT vacío")

            fecha_raw = ws.cell(row_idx, columnas["fecha"]).value if "fecha" in columnas else None
            if "fecha" in columnas:
                fecha_derivacion = _parsear_fecha(fecha_raw)
            if fecha_derivacion is None:
                raise ValueError(
                    f"Fecha inválida o ausente: {ws.cell(row_idx, columnas.get('fecha', 1)).value!r}"
                )
            if (
                mes_objetivo
                and anio_objetivo
                and (fecha_derivacion.month != mes_objetivo or fecha_derivacion.year != anio_objetivo)
            ):
                total -= 1
                continue
            fechas_hoja.append(fecha_derivacion)

            if "edad" in columnas:
                edad_valor = ws.cell(row_idx, columnas["edad"]).value
                try:
                    edad = int(float(str(edad_valor))) if edad_valor not in (None, "") else 0
                except (ValueError, TypeError):
                    edad = 0
            mayor_60 = edad >= 60
            if "mayor_60" in columnas:
                val_m60 = _normalizar(_cs(ws.cell(row_idx, columnas["mayor_60"]).value))
                if val_m60 in {"SI", "S", "1", "TRUE", "X"}:
                    mayor_60 = True
                elif val_m60 in {"NO", "N", "0", "FALSE", ""}:
                    mayor_60 = edad >= 60
            categoria, categoria_motivo = _normalizar_categoria_excel(categoria_excel, diagnostico, edad, catalogo)

            if not diagnostico:
                raise ValueError("Diagnóstico vacío")

            if estado_motivo:
                motivos_revision.append(estado_motivo)
            if not sector_oficial:
                motivos_revision.append("Sector territorial vacío.")
            if sector_cesfam_motivo:
                motivos_revision.append(sector_cesfam_motivo)
            if categoria_motivo:
                motivos_revision.append(categoria_motivo)

            kine_info = _resolver_kine(
                valores_explicitos=[
                    ("KINE ASIGNADO", valores["kine_asignado"]),
                ],
                usuarios_kine=usuarios_kine,
            )
            if kine_info["motivo_revision"]:
                motivos_revision.append(kine_info["motivo_revision"])

            motivos_revision.extend(_motivos_revision_bloqueante(observaciones_base, diagnostico))

            observaciones = _armar_observaciones(
                base=observaciones_base,
                sector_oficial=sector_oficial,
                sector_cesfam=sector_cesfam,
                recepcion_original=recepcion_original,
                kine_detectado=kine_info["kine_detectado"],
                estado_sugerido=estado_sugerido_raw,
                categoria=categoria,
                motivos_revision=motivos_revision,
                asignado_historico=asignado_historico,
            )

            dup_key = _dup_key(rut, fecha_derivacion, diagnostico)
            rut_recurrente = rut in ruts_existentes or rut in ruts_vistos_importacion
            if dup_key in duplicados_vistos or dup_key in existentes or rut_recurrente:
                if kine_info["usuario"]:
                    for paciente_previo in pacientes_a_crear:
                        if paciente_previo.rut == rut and paciente_previo.kine_asignado_id is None:
                            paciente_previo.kine_asignado = kine_info["usuario"]
                            paciente_previo._importacion_kine_detectado = kine_info["kine_detectado"]
                            break
                duplicados += 1
                registros.append(_registro_preview(
                    hoja=sheet_name, fila=row_idx, nombre=nombre, rut=rut,
                    fecha_derivacion=fecha_derivacion, edad=edad,
                    diagnostico=diagnostico, prioridad=prioridad, percapita_desde=desde,
                    sector_oficial=sector_oficial, sector_cesfam=sector_cesfam,
                    profesional=profesional, observaciones=observaciones,
                    mayor_60=mayor_60, categoria=categoria,
                    kine_asignado=kine_info["kine_detectado"],
                    estado_sugerido=estado_sugerido,
                    recepcion_original=recepcion_original,
                    asignado_historico=asignado_historico,
                    motivo_revision=" ".join(motivos_revision),
                    advertencias=motivos_revision,
                    es_duplicado=True,
                    telefono=telefono,
                    telefono_recados=telefono_recados,
                ))
                continue

            duplicados_vistos.add(dup_key)
            ruts_vistos_importacion.add(rut)
            fecha_cambio_estado = timezone.now() if estado_sugerido != Paciente.Estado.PENDIENTE else None
            paciente = Paciente(
                id_ccr=f"TMP{uuid.uuid4().hex[:9].upper()}",
                fecha_derivacion=fecha_derivacion,
                percapita_desde=desde,
                sector_oficial=sector_oficial,
                sector_cesfam=sector_cesfam,
                nombre=nombre,
                rut=rut,
                edad=edad,
                diagnostico=diagnostico,
                profesional=profesional,
                prioridad=prioridad,
                categoria=categoria,
                mayor_60=mayor_60,
                observaciones=observaciones,
                kine_asignado=kine_info["usuario"],
                estado=estado_sugerido,
                fecha_cambio_estado=fecha_cambio_estado,
                asignado_historico=asignado_historico,
                telefono=telefono,
                telefono_recados=telefono_recados,
            )
            paciente._importacion_estado_sugerido = estado_sugerido
            paciente._importacion_kine_detectado = kine_info["kine_detectado"]
            paciente._importacion_motivo_revision = " ".join(motivos_revision)
            paciente._importacion_asignado_historico = asignado_historico
            paciente._importacion_categoria_excel = bool(categoria_excel)
            pacientes_a_crear.append(paciente)
            registros.append(_registro_preview(
                hoja=sheet_name, fila=row_idx, nombre=nombre, rut=rut,
                fecha_derivacion=fecha_derivacion, edad=edad,
                diagnostico=diagnostico, prioridad=prioridad, percapita_desde=desde,
                sector_oficial=sector_oficial, sector_cesfam=sector_cesfam,
                profesional=profesional, observaciones=observaciones,
                mayor_60=mayor_60, categoria=categoria,
                kine_asignado=kine_info["kine_detectado"],
                estado_sugerido=estado_sugerido,
                recepcion_original=recepcion_original,
                asignado_historico=asignado_historico,
                motivo_revision=" ".join(motivos_revision),
                advertencias=motivos_revision,
                telefono=telefono,
                telefono_recados=telefono_recados,
            ))
        except Exception as exc:
            error_msg = str(exc)
            observaciones = _armar_observaciones(
                base=observaciones_base,
                sector_oficial=sector_oficial,
                sector_cesfam=sector_cesfam,
                recepcion_original=recepcion_original,
                kine_detectado="",
                estado_sugerido=estado_sugerido_raw,
                categoria=categoria,
                motivos_revision=motivos_revision,
                asignado_historico=asignado_historico,
            )
            errores.append({
                "hoja": sheet_name,
                "fila": row_idx,
                "motivo": error_msg,
                "nombre": nombre,
                "rut": rut,
                "fecha_derivacion": _fecha_preview(fecha_derivacion),
                "fecha_original": _valor_preview(ws.cell(row_idx, columnas["fecha"]).value) if "fecha" in columnas else "",
                "edad": edad,
                "diagnostico": diagnostico,
                "prioridad": prioridad,
                "percapita_desde": desde,
                "sector_oficial": sector_oficial,
                "sector_cesfam": sector_cesfam,
                "profesional": profesional,
                "observaciones": observaciones,
                "categoria": categoria,
                "kine_asignado": "",
                "estado_sugerido": estado_sugerido,
                "recepcion_original": recepcion_original,
                "asignado_historico": asignado_historico,
            })
            registros.append(_registro_preview(
                hoja=sheet_name, fila=row_idx, nombre=nombre, rut=rut,
                fecha_derivacion=fecha_derivacion, edad=edad,
                diagnostico=diagnostico, prioridad=prioridad, percapita_desde=desde,
                sector_oficial=sector_oficial, sector_cesfam=sector_cesfam,
                profesional=profesional, observaciones=observaciones,
                mayor_60=mayor_60, categoria=categoria,
                estado_sugerido=estado_sugerido,
                recepcion_original=recepcion_original,
                asignado_historico=asignado_historico,
                motivo_revision=" ".join(motivos_revision),
                advertencias=motivos_revision,
                error=error_msg,
            ))

    return {
        "registros": registros,
        "pacientes_a_crear": pacientes_a_crear,
        "errores": errores,
        "total": total,
        "duplicados": duplicados,
        "fechas_hoja": fechas_hoja,
    }


def _mes_desde_fechas(fechas: list[date]) -> str | None:
    """Detecta el mes dominante de una lista de fechas de derivación."""
    if not fechas:
        return None
    conteo: dict[int, int] = {}
    for f in fechas:
        conteo[f.month] = conteo.get(f.month, 0) + 1
    mes_num = max(conteo, key=lambda k: conteo[k])
    # Invertir MESES_NUM
    for nombre, num in MESES_NUM.items():
        if num == mes_num:
            return nombre
    return None


CAMPOS_EDITABLES = {
    "fecha", "nombre", "rut", "edad", "desde", "sector_oficial", "sector_cesfam",
    "diagnostico", "profesional", "prioridad", "observaciones",
}


def _aplicar_correcciones(wb, correcciones: list[dict] | None) -> None:
    """Aplica ediciones hechas en la previsualizacion sobre las celdas del libro.

    Cada correccion: {"hoja", "fila", "campos": {campo: valor}, "descartar": bool}.
    Descartar vacia la fila completa para que el parser la ignore.
    """
    if not correcciones:
        return
    por_hoja: dict[str, list[dict]] = {}
    for item in correcciones:
        if isinstance(item, dict) and item.get("hoja") in wb.sheetnames:
            por_hoja.setdefault(item["hoja"], []).append(item)

    for sheet_name, items in por_hoja.items():
        ws = wb[sheet_name]
        col_info = _detectar_columnas_dinamicas(ws)
        if col_info is None:
            continue
        col_info.pop("header_row")
        for item in items:
            try:
                fila = int(item.get("fila"))
            except (TypeError, ValueError):
                continue
            if fila < 1 or fila > ws.max_row:
                continue
            if item.get("descartar"):
                for col in range(1, ws.max_column + 1):
                    ws.cell(fila, col).value = None
                continue
            for campo, valor in (item.get("campos") or {}).items():
                if campo in CAMPOS_EDITABLES and campo in col_info:
                    ws.cell(fila, col_info[campo]).value = valor


def _procesar_derivaciones(
    archivo,
    mes_objetivo: int | None = None,
    anio_objetivo: int | None = None,
    periodo_forzado: tuple[int, int] | None = None,
    correcciones: list[dict] | None = None,
) -> dict:
    wb = load_workbook(filename=archivo, data_only=True)
    _aplicar_correcciones(wb, correcciones)

    total = 0
    duplicados = 0
    errores: list[dict] = []
    registros: list[dict] = []
    pacientes_a_crear: list[Paciente] = []
    meses_detectados: dict[str, int] = {}
    periodos_detectados: dict[str, int] = {}
    duplicados_vistos: set[tuple[str, date, str]] = set()
    ruts_vistos_importacion: set[str] = set()
    catalogo = cargar_catalogo()
    meses_ignorar = {_normalizar(m) for m in MESES_IGNORAR}
    existentes = {
        _dup_key(rut, fecha_derivacion, diagnostico)
        for rut, fecha_derivacion, diagnostico in Paciente.objects.values_list(
            "rut", "fecha_derivacion", "diagnostico"
        )
    }
    ruts_existentes = set(Paciente.objects.values_list("rut", flat=True))
    usuarios_kine = _usuarios_activos_kine_por_canonico()

    for sheet_name in wb.sheetnames:
        normalizado = _normalizar(sheet_name)
        if normalizado in meses_ignorar:
            continue

        ws = wb[sheet_name]

        # Intentar detectar columnas dinámicamente
        col_info = _detectar_columnas_dinamicas(ws)
        if col_info is None:
            # Hoja sin encabezados reconocibles → saltar silenciosamente
            continue

        header_row = col_info.pop("header_row")
        columnas = col_info

        resultado_hoja = _procesar_hoja(
            ws, sheet_name, columnas, header_row,
            existentes,
            ruts_existentes,
            ruts_vistos_importacion,
            duplicados_vistos,
            usuarios_kine,
            mes_objetivo=mes_objetivo,
            anio_objetivo=anio_objetivo,
            catalogo=catalogo,
        )

        total += resultado_hoja["total"]
        duplicados += resultado_hoja["duplicados"]
        errores.extend(resultado_hoja["errores"])
        registros.extend(resultado_hoja["registros"])
        pacientes_a_crear.extend(resultado_hoja["pacientes_a_crear"])
        registros_hoja = resultado_hoja["total"]

        # Determinar el mes de la hoja:
        # 1. Por nombre de hoja (ENERO, FEBRERO, etc.) → todos los registros van a ese mes
        # 2. Archivo base mezclado → distribuir por mes real de derivación
        mes_hoja = _mes_desde_hoja(sheet_name)
        if mes_hoja:
            # Hoja de un mes fijo: sumar todos los registros leídos, incluyendo recurrentes.
            meses_detectados[mes_hoja] = meses_detectados.get(mes_hoja, 0) + registros_hoja
        else:
            # Archivo base mezclado: distribuir cada paciente por su mes real
            for f in resultado_hoja["fechas_hoja"]:
                mes_nombre = None
                for nm, num in MESES_NUM.items():
                    if num == f.month:
                        mes_nombre = nm
                        break
                if mes_nombre:
                    meses_detectados[mes_nombre] = meses_detectados.get(mes_nombre, 0) + 1

        for f in resultado_hoja["fechas_hoja"]:
            periodo = _periodo_preview(f)
            if periodo:
                periodos_detectados[periodo] = periodos_detectados.get(periodo, 0) + 1

    _completar_edades_faltantes(pacientes_a_crear, registros)

    if periodo_forzado:
        # El usuario eligio a que mes pertenece el corte: todo el archivo se
        # asigna a ese periodo, sin alterar las fechas reales de derivacion.
        mes_f, anio_f = periodo_forzado
        clave = f"{anio_f}-{mes_f:02d}"
        leidos = sum(periodos_detectados.values()) or sum(meses_detectados.values()) or total
        periodos_detectados = {clave: leidos} if leidos else {}
        nombre_mes = next((nm for nm, num in MESES_NUM.items() if num == mes_f), None)
        meses_detectados = {nombre_mes: leidos} if nombre_mes and leidos else {}
        for item in (*registros, *errores):
            item["periodo_corte"] = clave

    return {
        "total": total,
        "duplicados": duplicados,
        "errores": errores,
        "registros": registros,
        "pacientes": pacientes_a_crear,
        "meses_detectados": meses_detectados,
        "periodos_detectados": periodos_detectados,
    }



def _completar_edades_faltantes(pacientes: list[Paciente], registros: list[dict]) -> int:
    """Completa la edad de derivaciones que la traen vacia (se leen como 0).

    Usa la edad de otra fila del mismo RUT en el archivo o, si no hay, la de un
    paciente ya registrado. Con la edad corregida se recalcula mayor_60; la
    categoria no cambia (sale del diagnostico, no de la edad). Devuelve cuantas
    edades completo.
    """
    sin_edad = [p for p in pacientes if not p.edad]
    if not sin_edad:
        return 0

    edades: dict[str, int] = {}
    for registro in registros:
        rut = registro.get("rut")
        edad = registro.get("edad") or 0
        if rut and edad > 0:
            edades[rut] = max(edades.get(rut, 0), edad)
    for p in pacientes:
        if p.rut and p.edad:
            edades[p.rut] = max(edades.get(p.rut, 0), p.edad)
    faltantes = {p.rut for p in sin_edad if p.rut and p.rut not in edades}
    if faltantes:
        for rut, edad in (
            Paciente.objects.filter(rut__in=faltantes, edad__gt=0).values_list("rut", "edad")
        ):
            edades[rut] = max(edades.get(rut, 0), edad)

    completadas = 0
    for p in sin_edad:
        edad = edades.get(p.rut)
        if not edad:
            continue
        p.edad = edad
        p.mayor_60 = p.mayor_60 or edad >= 60
        nota = "Edad tomada de otra derivación del mismo RUT."
        p.observaciones = f"{p.observaciones} {nota}".strip() if p.observaciones else nota
        completadas += 1

    if completadas:
        corregidos = {p.rut: p for p in sin_edad if p.edad}
        for registro in registros:
            p = corregidos.get(registro.get("rut"))
            if p and not registro.get("edad"):
                registro["edad"] = p.edad
                registro["mayor_60"] = p.mayor_60
                registro["categoria"] = p.categoria
    return completadas

def _resumen_registros_oficiales(registros: list[dict]) -> dict:
    registros_validos = [
        registro
        for registro in registros
        if registro.get("estado") not in {"ERROR", "DUPLICADO"}
    ]
    conteo_sector_cesfam: dict[str, int] = {}
    conteo_categoria: dict[str, int] = {}
    conteo_kine_asignado: dict[str, int] = {}
    ingresados = 0
    pendientes = 0
    asignado_historico_total = 0
    con_kine = 0

    for registro in registros_validos:
        estado_sugerido = registro.get("estado_sugerido") or Paciente.Estado.PENDIENTE
        if estado_sugerido == Paciente.Estado.INGRESADO:
            ingresados += 1
        if estado_sugerido == Paciente.Estado.PENDIENTE:
            pendientes += 1
        if registro.get("asignado_historico"):
            asignado_historico_total += 1

        kine = (registro.get("kine_asignado") or "").strip()
        if kine:
            con_kine += 1
            conteo_kine_asignado[kine] = conteo_kine_asignado.get(kine, 0) + 1

        sector_cesfam = registro.get("sector_cesfam") or "Sin dato"
        categoria = registro.get("categoria") or "Sin dato"
        conteo_sector_cesfam[sector_cesfam] = conteo_sector_cesfam.get(sector_cesfam, 0) + 1
        conteo_categoria[categoria] = conteo_categoria.get(categoria, 0) + 1

    return {
        "con_kine_asignado": con_kine,
        "sin_kine_asignado": max(0, len(registros_validos) - con_kine),
        "ingresados": ingresados,
        "pendientes": pendientes,
        "asignado_historico": asignado_historico_total,
        "conteo_sector_cesfam": conteo_sector_cesfam,
        "conteo_categoria": conteo_categoria,
        "conteo_kine_asignado": conteo_kine_asignado,
    }


def previsualizar_derivaciones(
    archivo,
    mes_objetivo: int | None = None,
    anio_objetivo: int | None = None,
    periodo_forzado: tuple[int, int] | None = None,
    correcciones: list[dict] | None = None,
) -> dict:
    procesado = _procesar_derivaciones(
        archivo,
        mes_objetivo=mes_objetivo,
        anio_objetivo=anio_objetivo,
        periodo_forzado=periodo_forzado,
        correcciones=correcciones,
    )
    errores_count = len(procesado["errores"])
    resumen_oficial = _resumen_registros_oficiales(procesado["registros"])
    return {
        "total": procesado["total"],
        "validos": len(procesado["pacientes"]),
        "nuevos": len(procesado["pacientes"]),
        "duplicados": procesado["duplicados"],
        "recurrentes": procesado["duplicados"],
        "errores": procesado["errores"],
        "errores_count": errores_count,
        "registros": procesado["registros"],
        "meses_detectados": procesado["meses_detectados"],
        "periodos_detectados": procesado["periodos_detectados"],
        **resumen_oficial,
    }


def parsear_derivaciones(
    archivo,
    mes_objetivo: int | None = None,
    anio_objetivo: int | None = None,
    periodo_forzado: tuple[int, int] | None = None,
    correcciones: list[dict] | None = None,
) -> dict:
    procesado = _procesar_derivaciones(
        archivo,
        mes_objetivo=mes_objetivo,
        anio_objetivo=anio_objetivo,
        periodo_forzado=periodo_forzado,
        correcciones=correcciones,
    )
    errores_count = len(procesado["errores"])
    resumen_oficial = _resumen_registros_oficiales(procesado["registros"])
    return {
        "total": procesado["total"],
        "importados": 0,  # La vista completa este valor después de crear pacientes.
        "nuevos": len(procesado["pacientes"]),
        "duplicados": procesado["duplicados"],
        "recurrentes": procesado["duplicados"],
        "errores": procesado["errores"],
        "errores_count": errores_count,
        "registros": procesado["registros"],
        "meses_detectados": procesado["meses_detectados"],
        "periodos_detectados": procesado["periodos_detectados"],
        "pacientes": procesado["pacientes"],
        **resumen_oficial,
    }


normalizar_texto = _normalizar
parsear_fecha = _parsear_fecha
