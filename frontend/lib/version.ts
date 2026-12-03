/** Versión visible de la app: número de package.json y commit desplegado (si se conoce). */
const NUMERO = process.env.NEXT_PUBLIC_APP_VERSION || "";
const COMMIT = process.env.NEXT_PUBLIC_APP_COMMIT || "";

export function textoVersion(numero = NUMERO, commit = COMMIT): string {
  if (!numero) return "";
  return commit ? `Versión ${numero} · ${commit}` : `Versión ${numero}`;
}
