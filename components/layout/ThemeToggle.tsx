'use client'

import { useSyncExternalStore } from 'react'
import { Sun, Moon } from 'lucide-react'
import { applyTheme, THEME_STORAGE_KEY, type Theme } from '@/lib/theme'

// O tema mora na classe `dark` do <html> (aplicada antes da primeira pintura pelo script de
// app/layout.tsx). Observar a classe mantém todos os seletores da tela sincronizados.
function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  return () => observer.disconnect()
}

const getTheme = (): Theme => (document.documentElement.classList.contains('dark') ? 'dark' : 'light')
const getServerTheme = (): Theme => 'dark'

// Troca com esmaecimento (View Transitions API). Sem suporte no navegador, ou com "reduzir
// movimento" ligado no sistema, a troca é imediata. Só vale para o clique do usuário.
function applyWithTransition(theme: Theme) {
  const doc = document as Document & { startViewTransition?: (update: () => void) => unknown }
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (!doc.startViewTransition || reduceMotion) return applyTheme(theme)
  doc.startViewTransition(() => applyTheme(theme))
}

function setTheme(theme: Theme) {
  applyWithTransition(theme)
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // Sem persistência — a escolha vale só até recarregar.
  }
}

// Um botão só: mostra o ícone e o nome do tema para o qual vai trocar.
export function useThemeSwitch() {
  const theme = useSyncExternalStore(subscribe, getTheme, getServerTheme)
  const next: Theme = theme === 'dark' ? 'light' : 'dark'
  return {
    label: next === 'light' ? 'Tema claro' : 'Tema escuro',
    Icon: next === 'light' ? Sun : Moon,
    toggle: () => setTheme(next),
  }
}

export default function ThemeToggle({ className = '' }: { className?: string }) {
  const { label, Icon, toggle } = useThemeSwitch()
  return (
    <button
      type="button"
      onClick={toggle}
      title={label}
      aria-label={label}
      className={`flex h-10 w-10 items-center justify-center rounded-ds-md border border-gray-200 bg-white text-gray-700 hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700 ${className}`}
    >
      <Icon className="h-5 w-5" />
    </button>
  )
}
