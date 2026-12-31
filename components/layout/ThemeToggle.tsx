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

function setTheme(theme: Theme) {
  applyTheme(theme)
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // Sem persistência — a escolha vale só até recarregar.
  }
}

const OPTIONS = [
  { value: 'light' as const, label: 'Tema claro', icon: Sun },
  { value: 'dark' as const, label: 'Tema escuro', icon: Moon },
]

interface ThemeToggleProps {
  // Um botão só (sidebar recolhida): mostra o ícone do tema para o qual vai trocar.
  compact?: boolean
  className?: string
}

export default function ThemeToggle({ compact = false, className = '' }: ThemeToggleProps) {
  const theme = useSyncExternalStore(subscribe, getTheme, getServerTheme)

  if (compact) {
    const next = OPTIONS.find((o) => o.value !== theme)!
    return (
      <button
        type="button"
        onClick={() => setTheme(next.value)}
        title={next.label}
        aria-label={next.label}
        className={`flex w-full items-center justify-center rounded-ds-md py-2.5 text-black/70 hover:bg-black/10 hover:text-black transition-colors duration-150 ${className}`}
      >
        <next.icon className="w-5 h-5" />
      </button>
    )
  }

  return (
    <div role="group" aria-label="Tema" className={`flex gap-1 rounded-ds-md bg-black/10 p-1 ${className}`}>
      {OPTIONS.map((option) => {
        const active = theme === option.value
        return (
          <button
            key={option.value}
            type="button"
            onClick={() => setTheme(option.value)}
            title={option.label}
            aria-label={option.label}
            aria-pressed={active}
            className={`flex flex-1 items-center justify-center rounded-ds-sm py-1.5 transition-colors duration-150 ${
              active ? 'bg-black text-brand-500' : 'text-black/70 hover:bg-black/10 hover:text-black'
            }`}
          >
            <option.icon className="w-4 h-4" />
          </button>
        )
      })}
    </div>
  )
}
