/**
 * Nivel en escala de grises: tres barras de altura creciente (como la señal del
 * teléfono) y el texto. Sirve para prioridad o riesgo sin sumar más colores a
 * una tabla donde el color ya lo usan la categoría y el sector.
 */
export default function NivelNeutro({
  nivel,
  label,
  titulo,
}: {
  /** 0 a 3 barras llenas. */
  nivel: 0 | 1 | 2 | 3;
  label: string;
  titulo?: string;
}) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap" title={titulo ?? label}>
      <span className="flex h-3 items-end gap-[2px]" aria-hidden="true">
        {[1, 2, 3].map((n) => (
          <span
            key={n}
            className={`w-[3px] rounded-sm ${n <= nivel ? "bg-slate-700 dark:bg-ink-black-100" : "bg-slate-200 dark:bg-ink-black-600"}`}
            style={{ height: `${n * 4}px` }}
          />
        ))}
      </span>
      <span
        className={`text-[12px] ${
          nivel === 3
            ? "font-bold text-slate-900 dark:text-white"
            : nivel === 0
              ? "font-medium text-slate-400 dark:text-ink-black-300"
              : "font-semibold text-slate-600 dark:text-ink-black-200"
        }`}
      >
        {label}
      </span>
    </span>
  );
}
