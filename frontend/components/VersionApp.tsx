import { textoVersion } from "@/lib/version";

/** Texto pequeño con la versión de la app, para el pie del menú y del login. */
export default function VersionApp({ corta = false, className = "" }: { corta?: boolean; className?: string }) {
  const texto = textoVersion();
  if (!texto) return null;
  const visible = corta ? texto.replace(/^Versión /, "v").replace(/ · .*/, "") : texto;
  return (
    <p title={texto} className={`select-text text-[10px] font-medium text-slate-400 dark:text-ink-black-300 ${className}`}>
      {visible}
    </p>
  );
}
