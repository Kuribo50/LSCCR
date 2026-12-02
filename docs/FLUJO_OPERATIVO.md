# Flujo operativo LSCCR

Este documento explica el flujo de negocio para entender por que existen los
estados y acciones principales.

## Roles y permisos

En pantalla todos los que atienden pacientes se llaman "Profesional"; en el
codigo el rol sigue siendo `KINE`.

| Rol | Que hace | Donde se aplica |
| --- | --- | --- |
| `ADMIN` | Todo, incluida la mantencion de cortes y la gestion de usuarios. | `IsAdminRole` |
| `MEDICO` | Solo carga derivaciones de TrakCare: Importar, Historial de cortes. Revierte su propia carga durante 10 minutos. Sin acceso a pacientes, reportes ni Revision de carga. | `IsAdminOrMedicoRole`, `BloqueaMedicoMixin` |
| `KINE` + `es_encargado` | Profesional encargado: lo del profesional mas Revision de carga y correccion a fondo de cualquier paciente (incluido el responsable). Puede haber varios; el Admin lo marca en Usuarios. | `IsAdminOrEncargado`, `es_encargado()` |
| `KINE` | Profesional: toma pacientes y trabaja su cartera (llamados, agenda, estados). De los datos del paciente solo edita `telefono`, `telefono_recados` y `email`. | `PacienteViewSet.update` |

El frontend replica estas reglas en `frontend/lib/roles.ts` (menu y bloqueo
por URL), pero la regla que vale es la del backend.

## Lista de espera

La lista de espera corresponde a pacientes `PENDIENTE` y `RESCATE`.

- `PENDIENTE`: persona derivada que aun no confirma ingreso.
- `RESCATE`: persona con primer contacto fallido o pendiente de segundo intento.

La vista `/lista-espera` muestra ambos estados de forma global. Los filtros por
responsable, sector, categoria o prioridad solo acotan esa vista.

## Llamados

La pantalla `/llamados` tiene dos secciones, ambas solo con pacientes que ya
tienen responsable CCR (un KINE ve solo su cartera):

- **Por contactar**: pacientes `PENDIENTE` y `RESCATE`.
- **Ingresados por citar**: `INGRESADO` sin `proxima_atencion`.

Cada seccion se agrupa en "Para llamar", "Reprogramados" (pidieron que los
llamen otro dia, `Paciente.proximo_llamado`) y "Sin telefono". Los datos vienen
de `GET /pacientes/cola-llamados/`.

Cada llamado registra su resultado real (`LlamadoPaciente.Resultado`). Reglas
(en `apps/pacientes/llamados.py`):

- **Contesta y agenda**: un `PENDIENTE`/`RESCATE` pasa a `INGRESADO` y queda
  citado en el mismo paso; un ingresado queda citado (fecha obligatoria).
- **No contesta**: suma un intento. Con `CCR_INTENTOS_PARA_RESCATE` (3) intentos
  en `PENDIENTE` pasa a `RESCATE`; con `CCR_INTENTOS_RESCATE_PARA_EGRESO` (2)
  intentos en `RESCATE` pasa a `EGRESO_ADMINISTRATIVO` con observacion
  obligatoria. Los intentos se cuentan desde que entro a su estado actual. En
  ingresados solo se registra.
- **Volver a llamar**: guarda la fecha en `proximo_llamado`; no cuenta como
  intento. Cualquier otro resultado limpia esa fecha.
- **Numero equivocado**: solo se registra; hay que corregir el telefono.
- **Rechaza la atencion**: `EGRESO_VOLUNTARIO`, con observacion.
- **Ya lo resolvio** (solo lista de espera): `EGRESO_ADMINISTRATIVO`, con
  observacion.
- **Otro**: solo se registra, con observacion.

Quien registro un llamado puede deshacerlo durante 10 minutos
(`POST /pacientes/{id}/deshacer-llamado/`): se restaura el paciente y se borran
el llamado y el movimiento de estado que genero.

## Rescate

`RESCATE` representa un segundo intento documentado. No es un egreso. Sirve para
mantener visible al paciente y registrar una decision posterior.

Desde `RESCATE` se puede:

- ingresar si confirma atencion;
- volver a pendiente si corresponde retomar seguimiento;
- egresar administrativamente si no hay respuesta y existe observacion.

## Ingreso

`INGRESADO` significa que el paciente ya entro al seguimiento CCR.

Puede ocurrir por:

- cambio manual de estado;
- llamado contestado;
- asistencia a una cita programada estando pendiente/rescate.

Al ingresar se completa `fecha_ingreso` si estaba vacia.

## Agenda

La agenda se basa en `proxima_atencion` y `fecha_siguiente_cita` del paciente.
Cada accion historica queda en `RegistroAgendaPaciente`.

Acciones:

- programar atencion;
- registrar asistencia;
- registrar no asistencia;
- reagendar;
- eliminar cita.

KINE solo gestiona su cartera. ADMIN puede gestionar globalmente.

## Inasistencias

Una no asistencia desde agenda genera `InasistenciaPaciente` solo si el paciente
esta `INGRESADO`. Esto evita contar inasistencias clinicas en personas que aun no
han ingresado.

Las inasistencias no justificadas suman a `n_inasistencias`. Con dos o mas, la
UI muestra alerta para evaluar `ABANDONO`.

`ABANDONO` solo debe registrarse desde `INGRESADO`.

## Egresos

Estados finales:

- `ABANDONO`
- `ALTA_MEDICA`
- `EGRESO_VOLUNTARIO`
- `EGRESO_ADMINISTRATIVO`
- `DERIVADO`

Los estados finales requieren nota/observacion. Al cerrar se completa
`fecha_egreso` si estaba vacia.

## Importacion mensual

La importacion mensual permite cargar derivaciones desde Excel o desde filas
pegadas.

Pasos:

1. Previsualizar: valida formato, muestra conteos y no crea pacientes.
2. Confirmar importacion (Medico o Admin): crea pacientes, detecta recurrentes
   y guarda observaciones de revision.
3. Revision de carga (profesional encargado o Admin): completa o descarta
   registros con datos incompletos, recurrentes o advertencias. El Medico no
   la ve: solo carga la informacion mes a mes.

Las observaciones viven en `ImportacionMensual.observaciones_revision`.

### Revertir una carga (10 minutos)

Cada subida guarda un `lote` (todos los cortes que genero el archivo) y sus
`efectos` sobre pacientes que ya existian (meses de espera sumados,
problemas creados, telefonos completados, movimientos). Durante 10 minutos
quien la cargo puede revertirla (`DELETE /importar/historial/corte/<id>/`):
se borran los pacientes creados y se restauran esos efectos. No se revierte si
algun paciente ya tiene llamados o citas, ni si la carga reemplazo otro corte.
Pasado el plazo la carga queda consolidada; solo el Admin puede limpiar un
corte o un periodo, como mantencion. Reglas en `apps/importar/reversion.py`.
Tampoco se revierte si algun problema creado por la carga ya se confirmo,
tomo o cerro (ver "Problemas del paciente").

### Problemas del paciente

Un paciente puede llegar derivado por mas de un problema. El RUT sigue siendo
unico por paciente: el problema principal vive en `Paciente` y los demas en
`ProblemaPaciente` (diseno en `docs/superpowers/specs/2026-12-01-problemas-paciente-design.md`).

1. Al importar, un RUT que ya existe con un problema nuevo (otra categoria
   clinica, o un texto no incluido si no se puede clasificar) crea un problema
   `POR_CONFIRMAR` con la fecha de esa derivacion. El diagnostico del paciente
   no se modifica. Si el problema ya existe, sigue siendo recurrente y suma
   meses de espera.
2. Un KINE, encargado o Admin lo confirma (puede corregir diagnostico y
   categoria) y queda `POR_TOMAR`: aparece en "Problemas por tomar" de la lista
   de espera aunque el paciente este Ingresado. Tambien puede descartarse con nota.
3. Un KINE lo toma (no se puede tomar dos veces) y pasa a `EN_ATENCION`. Lo
   cierra su responsable, un encargado o el Admin, con nota.
4. El estado del paciente no cambia por estas acciones, pero no se puede egresar
   (alta, egreso, derivado, abandono) con problemas abiertos.

Las transiciones viven en `apps/pacientes/services.py`; citas, llamados e
inasistencias siguen siendo por paciente, no por problema.

La ficha muestra los diagnosticos como una lista con una linea por ingreso
(`GET /pacientes/<id>/diagnosticos/`, `apps/pacientes/ingresos.py`; diseno en
`docs/superpowers/specs/2026-12-01-diagnosticos-ingresos-design.md`):

- **Ingreso**: el primer paso del paciente por la lista.
- **Reingreso**: cada regreso desde un estado final (alta, egreso, abandono,
  derivado) abre una linea nueva con su fecha. Se reconstruye del historial de
  cambios de estado (`MovimientoPaciente`); un cambio hecho sin pasar por el
  historial (por ejemplo "deshacer" un llamado) no deja detalle.
- **Otra derivacion**: un `ProblemaPaciente`, con su kine, la fecha en que se
  tomo (`fecha_toma`) y la de cierre.

Cada linea muestra "Derivado", "Ingresado" y "Egresado"; lo que no existe se
muestra como "sin dato", no se inventa. Las filas de otra derivacion llevan los
botones de confirmar, descartar, tomar y cerrar.

Los diagnosticos de varias lineas ya cargados se convierten con
`manage.py separar_problemas_existentes` (simula por defecto; `--aplicar`
exige `--respaldo RUTA.csv` fuera del repositorio).

### Categorias por diagnostico

La categoria de un paciente sale de su diagnostico, no de su edad. "Mayor o igual 65" es
un dato (la ficha muestra "Mayor 65" junto a la edad): una persona de 65 anos o mas es
ademas Lumbagos, Hombros, Artrosis, etc. Esta es la Fase 1 de
`docs/superpowers/specs/2026-12-01-categorias-por-diagnostico-design.md` (la Fase 2 agrega
varias categorias por paciente y la Fase 3 la revision en la importacion).

Cada linea del diagnostico se clasifica en tres capas (`apps/pacientes/categorias.py`):

1. Catalogo `DiagnosticoCatalogo`: la tabla "diagnostico -> hoja destino" de la hoja
   CATEGORIAS de la planilla del equipo. Coincidencia exacta, sin tildes ni mayusculas.
   Manda.
2. Reglas por palabras clave (`services.categoria_por_diagnostico`): respaldo; categoria
   provisoria.
3. Lo demas va a Otros neuros (regla de la planilla) y se marca "a revisar".

Orden de las categorias (el de las hojas de la planilla): AATT, Artrosis, Hombros, Lumbagos,
SDNT, Otros neuros, SDT, Neuro prioritarios; despues Dupla y No categorizado. "Neuro
prioritarios" es una categoria nueva (ACV, Parkinson y secuelas) y "OA menor 65" ahora se
llama "Artrosis".

Comandos (simulan por defecto; `--aplicar` exige `--respaldo RUTA.csv` fuera del
repositorio y no sobrescribe un archivo existente):

- `manage.py sembrar_catalogo_categorias ARCHIVO.xlsx [--aplicar] [--reemplazar-demo]`:
  carga la tabla de la planilla al catalogo.
- `manage.py recalcular_categorias [--aplicar --respaldo RUTA.csv] [--revisar RUTA.csv]`:
  recalcula la categoria de los pacientes con "Mayor o igual 65" y de los Otros neuros que
  son Neuro prioritarios. Los demas no cambian; los que no coinciden con su diagnostico
  solo se listan.

Al importar, la categoria sale del diagnostico (catalogo y reglas). Una columna de categoria
con "Mayor o igual 65" se trata como dato de edad, y se aceptan los nombres de hoja de la
planilla (Artrosis, Hombro doloroso, Otros neuromusculares, Neuro prioritarios).

### Varias categorias por paciente (Fase 2)

Un paciente puede tener varias categorias, una por cada linea de su diagnostico (y por cada
problema adicional). Se guardan en `CategoriaPaciente` (paciente, categoria, origen
DIAGNOSTICO / PLANILLA / MANUAL, `a_revisar`, motivo). `Paciente.categoria` sigue siendo la
categoria principal y nunca la modifica la sincronizacion (`sincronizar_categorias`).

- Se sincronizan solas al crear el paciente, al cambiar el diagnostico y al crear, editar o
  borrar un problema; el importador y los comandos que usan `update()` las sincronizan de forma
  explicita.
- Un paciente sin filas se lee con su categoria principal.
- La lista de espera, la ficha, el filtro, la busqueda y el reporte cuentan al paciente en
  todas sus categorias (por eso la suma del reporte puede superar el total de pacientes, y la
  pantalla de estadisticas lo avisa).
- En la ficha, cada linea del diagnostico muestra su propia categoria; un punto ambar marca la
  que es provisoria (`a_revisar`).
- Las categorias que la planilla trae distintas de las del diagnostico quedan como filas
  PLANILLA "a revisar".
- Comando `manage.py rellenar_categorias [--aplicar]`: rellena las categorias de los pacientes
  existentes. Simula por defecto (en una transaccion que se deshace) y es repetible. Hay que
  correr antes `manage.py migrate` (migracion `0028`).

## Telefonos

Las planillas de derivacion del CESFAM no traen telefono, y sin telefono el
paciente queda en "Sin telefono" en la cola de llamados. Hay dos vias:

- Importacion mensual: si la planilla trae columnas `TELEFONO`/`FONO`/`CELULAR`
  y `TELEFONO RECADOS`, se guardan en los pacientes nuevos y completan los
  telefonos vacios de pacientes ya registrados (recurrentes).

Reglas (`apps/pacientes/telefonos.py`): un telefono existente nunca se pisa;
si el archivo trae otro numero y ambos campos estan ocupados, queda como
conflicto para revisar a mano. Los numeros se guardan como `+56XXXXXXXXX`
cuando tienen 9 digitos (u 11 con el 56); 8 digitos se guardan sin prefijo
porque es ambiguo. Completar telefonos al importar no genera movimientos de estado.

## Reportes

Los reportes separan:

- corte mensual por fecha de derivacion;
- actividad del mes por fecha de ingreso/egreso;
- distribuciones por estado, prioridad, categoria, sector y diagnostico;
- reporte por responsable CCR.
