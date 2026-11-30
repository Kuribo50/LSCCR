// Clases de los botones de acción de la Agenda (filas de citas, paneles de seguimiento
// y modal Gestionar cita). Un solo lugar para que todos se vean iguales.

export const botonBase =
  "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold outline-none transition-colors focus-visible:ring-2 disabled:opacity-50";

/** Acción principal: el mismo azul del proyecto que ccr-control-button-primary. */
export const botonPrimario = `${botonBase} bg-[color:var(--action)] text-white hover:bg-[color:var(--action-hover)] focus-visible:ring-slate-950/30`;

/** Acción secundaria neutra: blanco con borde. */
export const botonSecundario = `${botonBase} border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 focus-visible:ring-slate-950/20 dark:border-ink-black-600 dark:bg-ink-black-800 dark:text-ink-black-200 dark:hover:bg-ink-black-700`;

/** Neutro que se tiñe de ámbar al pasar el mouse (p. ej. "No asistió"). */
export const botonAviso = `${botonBase} border border-slate-200 bg-white text-slate-700 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800 focus-visible:ring-amber-500/30 dark:border-ink-black-600 dark:bg-ink-black-800 dark:text-ink-black-200`;

/** Neutro que se tiñe de rojo al pasar el mouse (p. ej. "Eliminar"). */
export const botonPeligro = `${botonBase} border border-slate-200 bg-white text-slate-700 hover:border-red-300 hover:bg-red-50 hover:text-red-700 focus-visible:ring-red-500/30 dark:border-ink-black-600 dark:bg-ink-black-800 dark:text-ink-black-200`;
