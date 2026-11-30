'use client'

import { createContext, useContext, useEffect, useState, ReactNode } from 'react'
import { api, setMemoryToken } from './api'
import { setAuthCookies, clearAuthCookies, getAccessToken } from '@/app/actions'
import type { Usuario } from './types'
import { AnimatePresence, motion } from 'framer-motion'

interface AuthCtx {
  user: Usuario | null
  loading: boolean
  login: (rut: string, password: string) => Promise<Usuario>
  logout: () => Promise<void>
  refreshUser: () => Promise<Usuario | null>
}

const AuthContext = createContext<AuthCtx | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Usuario | null>(null)
  const [loading, setLoading] = useState(true)
  // Transición de cierre de sesión: cubre la pantalla mientras se limpia la sesión.
  const [cerrando, setCerrando] = useState(false)

  useEffect(() => {
    let mounted = true
    const hardStop = setTimeout(() => {
      if (mounted) setLoading(false)
    }, 6500)

    async function bootstrapAuth() {
      try {
        // Hidrata el token en memoria desde cookie httpOnly usando server action.
        // Luego /auth/me/ confirma que el usuario sigue activo en backend.
        const access = await getAccessToken()
        if (access) setMemoryToken(access)
      } catch {
        // Si falla la hidratación, seguimos con /auth/me/
      }

      api
        .get<Usuario>('/auth/me/')
        .then((u) => {
          if (mounted) setUser(u)
        })
        .catch(() => {
          if (mounted) setUser(null)
        })
        .finally(() => {
          clearTimeout(hardStop)
          if (mounted) setLoading(false)
        })
    }

    void bootstrapAuth()

    return () => {
      mounted = false
      clearTimeout(hardStop)
    }
  }, [])

  async function refreshUser() {
    const u = await api.get<Usuario>('/auth/me/')
    setUser(u)
    return u
  }

  async function login(rut: string, password: string) {
    // Login obtiene tokens JWT, los deja en cookies httpOnly y recarga perfil.
    const tokens = await api.post<{access: string, refresh: string}>('/auth/login/', { rut, password })
    await setAuthCookies(tokens.access, tokens.refresh)
    setMemoryToken(tokens.access)
    const u = await refreshUser()
    return u
  }

  async function logout() {
    // Muestra la transición de salida antes de limpiar, para que el overlay
    // alcance a animarse (respeta prefers-reduced-motion: casi sin espera).
    const prefiereQuieto =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
    setCerrando(true)
    try {
      await new Promise((r) => setTimeout(r, prefiereQuieto ? 0 : 520))

      // No basta con limpiar estado React: tambien se eliminan cookies para que
      // middleware no vuelva a autenticar la siguiente navegacion.
      await clearAuthCookies()
      setMemoryToken(null)
      setUser(null)

      // Limpia datos de pacientes almacenados en localStorage para evitar que
      // queden accesibles en el navegador despues del cierre de sesion.
      if (typeof window !== 'undefined') {
        window.localStorage.removeItem('ccr:paciente-search-history')
      }
    } finally {
      // Apaga el overlay siempre, para que no quede "pegado" tras redirigir
      // a /login (el AuthProvider envuelve toda la app, incluido el login).
      setCerrando(false)
    }
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, refreshUser }}>
      {children}
      <AnimatePresence>
        {cerrando && (
          <motion.div
            className="fixed inset-0 z-[60] flex flex-col items-center justify-center overflow-hidden"
            style={{ background: 'linear-gradient(135deg, rgba(38,80,176,0.55) 0%, rgba(59,116,232,0.45) 55%, rgba(31,122,77,0.55) 125%)', backdropFilter: 'blur(14px) saturate(1.2)', WebkitBackdropFilter: 'blur(14px) saturate(1.2)' }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            aria-hidden="true"
          >
            <motion.span
              className="pointer-events-none absolute -right-16 top-12 h-72 w-72 rounded-full"
              style={{ filter: 'blur(60px)', background: 'rgba(16,185,129,0.4)' }}
              animate={{ scale: [1, 1.15, 1], opacity: [0.7, 1, 0.7] }}
              transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }}
            />
            <motion.p
              className="relative z-10 mt-6 text-[15px] font-bold tracking-wide text-white"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.25, duration: 0.4 }}
            >
              Nos vemos pronto
            </motion.p>
            <motion.span
              className="mt-4 h-6 w-6 animate-spin rounded-full border-2 border-white/30 border-t-white"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.35, duration: 0.4 }}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be inside AuthProvider')
  return ctx
}
