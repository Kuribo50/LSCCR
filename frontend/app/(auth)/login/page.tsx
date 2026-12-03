"use client";

import { useEffect, useState, FormEvent } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { useAuth } from "@/lib/auth-context";
import { formatearRut, rutParaApi } from "@/lib/rut";
import { api } from "@/lib/api";
import { precargar } from "@/lib/swr";
import { useMontado } from "@/lib/useMontado";
import LoaderKine from "@/components/LoaderKine";
import logoHorizontal from "../../../public/logoHorizontal.png";
import type { IconType } from "react-icons";
import { FiActivity, FiAlertCircle, FiArrowRight, FiCheck, FiEye, FiEyeOff, FiLock, FiMoon, FiShield, FiSun, FiUploadCloud, FiUser } from "react-icons/fi";
import VersionApp from "@/components/VersionApp";

const IS_DEMO = process.env.NEXT_PUBLIC_DEMO_MODE === "true";
const DEMO_PASSWORD = "Ccr2025*";
const DEFAULT_RUT = "66666666K";
const REMEMBER_RUT_KEY = "ccr-login-rut";
const REMEMBER_SESSION_KEY = "ccr-login-remember";
const LOGIN_THEME_KEY = "ccr-login-theme";
const BRAND_ALT = "Centro Comunitario de Rehabilitación CESFAM Dr. Alberto Reyes";
const FOTO_FONDO = "https://assets.bancochile.cl/uploads/000/048/854/7f145919-c9b2-40dd-950f-a850f1e76bf2/original/torres-del-paine.jpg";

type QuickUser = { id: string; nombre: string; rut: string; rol: string; icon: IconType };

const QUICK_GROUPS: { titulo: string; usuarios: QuickUser[] }[] = [
  { titulo: "Administración", usuarios: [
    { id: "admin", nombre: "Administrador CCR", rut: "66666666K", rol: "Administrador", icon: FiShield },
    { id: "medico", nombre: "Médico CCR", rut: "99999999K", rol: "Médico", icon: FiUploadCloud },
  ] },
  { titulo: "Profesionales", usuarios: [
    { id: "kine-seba-salgado", nombre: "Sebastián Salgado", rut: "11111111K", rol: "Profesional", icon: FiActivity },
    { id: "kine-seba-campos", nombre: "Sebastián Campos", rut: "22222222K", rol: "Profesional", icon: FiActivity },
    { id: "kine-mane", nombre: "Mane Sáez", rut: "33333333K", rol: "Profesional encargada", icon: FiActivity },
    { id: "kine-pilar", nombre: "Pilar Alarcón", rut: "77777777K", rol: "Profesional", icon: FiActivity },
    { id: "kine-karen", nombre: "Karen Torres", rut: "88888888K", rol: "Profesional", icon: FiActivity },
  ] },
];

const QUICK_USERS = QUICK_GROUPS.flatMap((g) => g.usuarios);

function normalizeLoginError(rawMessage: string) {
  const lower = rawMessage.toLowerCase();
  if (lower.includes("no active account") || lower.includes("credentials") || lower.includes("cuenta de usuario activa") || lower.includes("credenciales")) {
    return { title: "Credenciales incorrectas", detail: "Revisa el RUT y la contraseña. Si el usuario existe, confirma que la cuenta esté activa." };
  }
  if (lower.includes("network") || lower.includes("fetch")) {
    return { title: "No se pudo conectar", detail: "Verifica que el servidor esté encendido y vuelve a intentar." };
  }
  return { title: "No se pudo iniciar sesión", detail: rawMessage || "Ocurrió un problema al validar las credenciales." };
}

const INPUT = "h-[52px] w-full rounded-xl border border-[color:var(--border-input)] bg-[color:var(--bg-input)] text-[15px] font-semibold text-[color:var(--text-primary)] outline-none transition-colors placeholder:font-medium placeholder:text-[color:var(--text-placeholder)] focus:border-[color:var(--brand)] focus:ring-2 focus:ring-[color:var(--brand-focus-ring)]";

function AccesoRapido({ usuario, seleccionado, onClick }: { usuario: QuickUser; seleccionado: boolean; onClick: () => void }) {
  const Icon = usuario.icon;
  return (
    <button type="button" onClick={onClick} aria-pressed={seleccionado}
      className={"flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-white/60 " + (seleccionado ? "border-white/70 bg-white/20" : "border-white/20 hover:border-white/40 hover:bg-white/10")}>
      <span className={"flex h-8 w-8 shrink-0 items-center justify-center rounded-lg " + (seleccionado ? "bg-white text-[#2650b0]" : "bg-white/15 text-white")}>
        <Icon size={15} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-bold text-white">{usuario.nombre}</span>
        <span className="block truncate text-[11px] font-semibold tabular-nums text-white/70">{usuario.rol} - {formatearRut(usuario.rut)}</span>
      </span>
      {seleccionado && <FiCheck className="shrink-0 text-white" size={15} aria-hidden="true" />}
    </button>
  );
}

export default function LoginPage() {
  const { login } = useAuth();
  const router = useRouter();
  const [rut, setRut] = useState(IS_DEMO ? formatearRut(DEFAULT_RUT) : "");
  const [password, setPassword] = useState(IS_DEMO ? DEMO_PASSWORD : "");
  const [selectedQuickRut, setSelectedQuickRut] = useState(IS_DEMO ? DEFAULT_RUT : "");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberSession, setRememberSession] = useState(true);
  const [darkMode, setDarkMode] = useState(false);
  const [error, setError] = useState<{ title: string; detail: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [saliendo, setSaliendo] = useState(false);

  const montado = useMontado();
  const [preferenciasAplicadas, setPreferenciasAplicadas] = useState(false);
  if (montado && !preferenciasAplicadas) {
    setPreferenciasAplicadas(true);
    const savedTheme = window.localStorage.getItem(LOGIN_THEME_KEY);
    const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)")?.matches;
    setDarkMode(savedTheme ? savedTheme === "dark" : Boolean(prefersDark));
    const savedRemember = window.localStorage.getItem(REMEMBER_SESSION_KEY);
    const shouldRemember = savedRemember !== "false";
    setRememberSession(shouldRemember);
    const savedRut = window.localStorage.getItem(REMEMBER_RUT_KEY);
    if (shouldRemember && savedRut) { setRut(formatearRut(savedRut)); setSelectedQuickRut(savedRut.replace(/[^0-9Kk]/g, "").toUpperCase()); }
  }

  useEffect(() => { if (preferenciasAplicadas) document.documentElement.classList.toggle("dark", darkMode); }, [darkMode, preferenciasAplicadas]);

  function toggleDarkMode() {
    const next = !darkMode;
    setDarkMode(next);
    document.documentElement.classList.toggle("dark", next);
    window.localStorage.setItem(LOGIN_THEME_KEY, next ? "dark" : "light");
  }

  function handleQuickUserSelect(rutUsuario: string) {
    if (!IS_DEMO) return;
    setSelectedQuickRut(rutUsuario);
    setError(null);
    setRut(formatearRut(rutUsuario));
    setPassword(DEMO_PASSWORD);
  }

  function handleRememberChange(checked: boolean) {
    setRememberSession(checked);
    window.localStorage.setItem(REMEMBER_SESSION_KEY, String(checked));
    if (!checked) window.localStorage.removeItem(REMEMBER_RUT_KEY);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const rutApi = rutParaApi(rut);
      await login(rutApi, password);
      if (rememberSession) window.localStorage.setItem(REMEMBER_RUT_KEY, rutApi);
      // Adelanta trabajo durante la transicion (3s): el codigo de /inicio y
      // los datos que esa pantalla pide al montar, para llegar con todo cargado.
      router.prefetch("/inicio");
      precargar("/pacientes/dashboard-resumen/");
      precargar("/pacientes/alertas-operativas/?limite=30");
      precargar("/pacientes/?estado=PENDIENTE");
      precargar(`/reportes/serie-mensual/?anio=${new Date().getFullYear()}`);
      void api.get("/pacientes/dashboard-resumen/").catch(() => {});
      void api.get("/pacientes/alertas-operativas/?limite=30").catch(() => {});
      setSaliendo(true);
      window.setTimeout(() => router.replace("/inicio"), 3000);
    } catch (err: unknown) {
      const errorData = err as { non_field_errors?: string[]; detail?: string; message?: string };
      const rawMessage = errorData.non_field_errors?.[0] || errorData.detail || errorData.message || "Error al iniciar sesión.";
      setError(normalizeLoginError(rawMessage));
    } finally {
      setLoading(false);
    }
  }

  const accesos = IS_DEMO && (
    <div className="space-y-3">
      {QUICK_GROUPS.map((grupo) => (
        <div key={grupo.titulo}>
          <p className="px-1 pb-1 text-[11px] font-bold uppercase tracking-wide text-white/60">{grupo.titulo}</p>
          <div className="space-y-1">
            {grupo.usuarios.map((usuario) => (
              <AccesoRapido key={usuario.id} usuario={usuario} seleccionado={selectedQuickRut === usuario.rut} onClick={() => handleQuickUserSelect(usuario.rut)} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <div className="relative isolate flex h-screen w-full flex-col overflow-hidden bg-[color:var(--bg-app)] lg:flex-row">
      <AnimatePresence>
        {saliendo && (
          <motion.div className="fixed inset-0 z-50 flex flex-col items-center justify-center"
            style={{ background: "rgba(0,0,0,0.18)" }}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }} aria-hidden="true">
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3, duration: 0.4 }} className="mt-6 [&_p]:!text-white">
              <LoaderKine texto="Preparando tu espacio de trabajo..." retrasoMs={0} enLinea />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Columna formulario: centrada, sin scroll */}
      <motion.div className="relative z-10 flex h-full w-full flex-col lg:w-[44%] lg:min-w-[420px]" animate={{ opacity: saliendo ? 0 : 1 }} transition={{ duration: 0.4, ease: "easeOut" }}>
        <header className="flex shrink-0 items-center justify-end px-5 pt-5 sm:px-8">
          <button type="button" onClick={toggleDarkMode} aria-label={darkMode ? "Activar modo claro" : "Activar modo oscuro"} className="ccr-control-button inline-flex items-center gap-2">
            {darkMode ? <FiSun size={14} aria-hidden="true" /> : <FiMoon size={14} aria-hidden="true" />}
            {darkMode ? "Modo claro" : "Modo oscuro"}
          </button>
        </header>

        <main className="flex flex-1 items-center justify-center overflow-hidden px-6 sm:px-10">
          <motion.div className="w-full max-w-[460px]" initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}>
            <Image src={logoHorizontal} alt={BRAND_ALT} className="mb-9 h-auto w-[230px] object-contain" sizes="190px" priority />
            <h1 className="text-[32px] font-extrabold tracking-tight text-[color:var(--text-primary)]">Bienvenido a tu sistema</h1>
            <p className="mt-1.5 text-[14px] font-medium text-[color:var(--text-muted)]">Ingresa con tu RUT institucional</p>

            <form onSubmit={handleSubmit} className="mt-7 space-y-5" noValidate>
              <div className="space-y-1.5">
                <label htmlFor="rut" className="text-[13px] font-bold text-[color:var(--text-secondary)]">RUT</label>
                <div className="relative">
                  <FiUser className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[color:var(--text-placeholder)]" size={16} aria-hidden="true" />
                  <input id="rut" type="text" inputMode="text" autoComplete="username" value={rut}
                    onChange={(e) => { const nextRut = e.target.value.replace(/[^0-9Kk]/g, "").toUpperCase(); setRut(formatearRut(e.target.value)); setSelectedQuickRut(IS_DEMO && QUICK_USERS.some((u) => u.rut === nextRut) ? nextRut : ""); setError(null); }}
                    placeholder="11.111.111-K" maxLength={12} required aria-invalid={Boolean(error)} aria-describedby={error ? "login-error" : undefined} className={INPUT + " pl-10 pr-3 tabular-nums"} />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="password" className="text-[13px] font-bold text-[color:var(--text-secondary)]">Contraseña</label>
                <div className="relative">
                  <FiLock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[color:var(--text-placeholder)]" size={16} aria-hidden="true" />
                  <input id="password" type={showPassword ? "text" : "password"} autoComplete="current-password" value={password}
                    onChange={(e) => { setPassword(e.target.value); setError(null); }} placeholder="Ingresa tu contraseña" required
                    aria-invalid={Boolean(error)} aria-describedby={error ? "login-error" : undefined} className={INPUT + " pl-10 pr-12"} />
                  <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                    className="absolute right-2 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-[color:var(--text-placeholder)] outline-none transition-colors hover:bg-[color:var(--bg-hover)] hover:text-[color:var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[color:var(--brand-focus-ring)]">
                    {showPassword ? <FiEyeOff size={16} /> : <FiEye size={16} />}
                  </button>
                </div>
              </div>

              <label htmlFor="remember-session" className="flex cursor-pointer items-center gap-2 text-[13px] font-semibold text-[color:var(--text-secondary)]">
                <input id="remember-session" type="checkbox" checked={rememberSession} onChange={(e) => handleRememberChange(e.target.checked)} className="h-4 w-4 rounded border-[color:var(--border-input)] text-[color:var(--action)] focus:ring-[color:var(--brand-focus-ring)]" />
                Recordar mi RUT en este equipo
              </label>

              {error && (
                <div id="login-error" role="alert" className="ccr-login-alert flex gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 dark:border-red-500/30 dark:bg-red-500/10">
                  <FiAlertCircle className="mt-0.5 shrink-0 text-red-600 dark:text-red-300" size={16} aria-hidden="true" />
                  <div>
                    <p className="text-[13px] font-bold text-red-800 dark:text-red-200">{error.title}</p>
                    <p className="mt-0.5 text-[12px] font-medium text-red-700 dark:text-red-200/90">{error.detail}</p>
                  </div>
                </div>
              )}

              <button type="submit" disabled={loading || !rut.trim() || !password.trim()}
                className="flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-[color:var(--action)] px-4 text-[15px] font-bold text-white outline-none transition-all hover:bg-[color:var(--action-hover)] hover:shadow-[0_10px_26px_-8px_rgba(30,58,138,0.7)] focus-visible:ring-2 focus-visible:ring-[color:var(--brand-focus-ring)] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60">
                {loading ? (<><span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" aria-hidden="true" /> Verificando…</>) : (<>Ingresar <FiArrowRight size={16} aria-hidden="true" /></>)}
              </button>
            </form>

            <p className="mt-6 text-center text-[12px] font-medium text-[color:var(--text-subtle)]">¿Olvidaste tu contraseña? Pide al administrador que la reinicie.</p>
            <VersionApp className="mt-3 text-center" />
          </motion.div>
        </main>
      </motion.div>

      {/* Panel con foto (derecha) */}
      <motion.aside className={(saliendo ? "fixed inset-0 z-[45] block" : "relative hidden lg:block lg:flex-1") + " h-full overflow-hidden"} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.6 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={FOTO_FONDO} alt="Parque Nacional Torres del Paine" className="absolute inset-0 h-full w-full object-cover" />
        <span className="absolute inset-0 bg-gradient-to-br from-black/40 via-black/20 to-black/55" aria-hidden="true" />
        <span className={(saliendo ? "hidden " : "") + "absolute -left-px top-0 h-full w-[36px] bg-[color:var(--bg-app)]"} style={{ borderTopRightRadius: "100% 42px", borderBottomRightRadius: "100% 42px" }} aria-hidden="true" />

        <motion.div className={(saliendo ? "hidden " : "") + "absolute left-1/2 top-16 flex max-h-[calc(100vh-7rem)] w-[400px] max-w-[85%] -translate-x-1/2 flex-col overflow-hidden rounded-3xl border border-white/10 bg-black/55 p-5 text-white shadow-[0_24px_70px_-20px_rgba(0,0,0,0.7)] backdrop-blur-md"}
          initial={{ opacity: 0, y: 24 }} animate={{ opacity: saliendo ? 0 : 1, y: 0 }} transition={{ duration: 0.25, ease: "easeOut" }}>
          <span className="inline-flex items-center justify-center rounded-xl bg-white px-3 py-2 shadow-lg">
            <Image src={logoHorizontal} alt={BRAND_ALT} className="h-auto w-[150px] object-contain" sizes="150px" priority />
          </span>
          <h2 className="mt-4 text-[20px] font-extrabold leading-tight tracking-tight">Lista de Espera CCR</h2>
          <p className="mt-1 text-[13px] font-medium text-white/80">Centro Comunitario de Rehabilitación - CESFAM Dr. Alberto Reyes</p>
          {IS_DEMO && (
            <div className="mt-4 flex min-h-0 flex-1 flex-col border-t border-white/15 pt-3">
              <p className="mb-3 text-[11px] font-extrabold uppercase tracking-wide text-white/70">Accesos de prueba</p>
              <div className="min-h-0 flex-1 overflow-y-auto pr-1">{accesos}</div>
            </div>
          )}
        </motion.div>

        <p className="absolute bottom-5 left-0 right-0 text-center text-[11px] font-medium text-white/80">Parque Nacional Torres del Paine, Región de Magallanes</p>
      </motion.aside>
    </div>
  );
}