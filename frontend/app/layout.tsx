import type { Metadata } from 'next'
import localFont from 'next/font/local'
import { AuthProvider } from '@/lib/auth-context'
import { ToastProvider } from '@/lib/toast-context'
import './globals.css'

// Montserrat alojada en el proyecto: funciona sin internet (intranet) y no depende de Google Fonts.
const montserrat = localFont({
  src: './fonts/Montserrat-latin-variable.woff2',
  variable: '--font-montserrat',
  weight: '100 900',
  display: 'swap',
})

export const metadata: Metadata = {
  title: 'Lista de Espera CCR',
  description: 'CESFAM Dr. Alberto Reyes – DISAM Tomé – Servicio de Salud Talcahuano',
  icons: {
    icon: '/icon.ico',
    shortcut: '/icon.ico',
  },
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function () {
                try {
                  var savedTheme = localStorage.getItem('ccr-theme');
                  var systemPrefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
                  var theme = savedTheme === 'dark' || savedTheme === 'light'
                    ? savedTheme
                    : (systemPrefersDark ? 'dark' : 'light');
                  var root = document.documentElement;
                  root.classList.toggle('dark', theme === 'dark');
                  root.setAttribute('data-theme', theme);
                } catch (e) {}
              })();
            `,
          }}
        />
      </head>
      <body className={montserrat.variable}>
        <ToastProvider>
          <AuthProvider>{children}</AuthProvider>
        </ToastProvider>
      </body>
    </html>
  )
}
