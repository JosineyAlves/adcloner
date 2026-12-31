'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { ChevronDown, LogOut, User } from 'lucide-react'
import { getInitials } from '@/lib/utils'
import { useThemeSwitch } from './ThemeToggle'

interface AccountMenuProps {
  name: string
  // Sidebar recolhida: só o avatar.
  compact?: boolean
  onNavigate?: () => void
  onLogout: () => void
}

const itemClass =
  'flex w-full items-center gap-3 rounded-ds-md px-3 py-2.5 text-left text-sm font-medium text-gray-700 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-white/5 dark:hover:text-white'

// Menu da conta, no rodapé da sidebar. Vai para o <body> (portal) porque a sidebar corta o que
// passa da sua largura quando está recolhida.
export default function AccountMenu({ name, compact = false, onNavigate, onLogout }: AccountMenuProps) {
  const [position, setPosition] = useState<{ left: number; bottom: number; width: number } | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const theme = useThemeSwitch()
  const open = position !== null

  const close = () => setPosition(null)

  const toggle = () => {
    if (open) return close()
    const rect = buttonRef.current!.getBoundingClientRect()
    setPosition({
      left: rect.left,
      bottom: window.innerHeight - rect.top + 8,
      width: Math.max(rect.width, 208),
    })
  }

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node
      if (!menuRef.current?.contains(target) && !buttonRef.current?.contains(target)) close()
    }
    const onKeyDown = (e: KeyboardEvent) => e.key === 'Escape' && close()
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', close)
    }
  }, [open])

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        aria-label="Menu da conta"
        aria-expanded={open}
        title={compact ? name : undefined}
        className={`flex w-full items-center rounded-ds-md text-sm font-medium text-white hover:bg-white/5 transition-colors duration-150 ${
          compact ? 'justify-center py-2' : 'gap-2 bg-white/[0.06] px-2 py-2.5'
        } ${open ? 'bg-white/5' : ''}`}
      >
        <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-brand-500 text-[11px] font-semibold text-black">
          {getInitials(name)}
        </span>
        {!compact && (
          <>
            <span className="min-w-0 flex-1 text-left">
              <span className="block truncate">{name}</span>
              <span className="block text-[11px] font-normal text-gray-400">Minha conta</span>
            </span>
            <ChevronDown className={`h-4 w-4 flex-shrink-0 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} />
          </>
        )}
      </button>

      {position &&
        createPortal(
          <div
            ref={menuRef}
            style={position}
            className="fixed z-[60] rounded-ds-lg border border-gray-200 bg-white p-1.5 shadow-xl dark:border-gray-700 dark:bg-gray-800"
          >
            <Link
              href="/perfil"
              onClick={() => {
                close()
                onNavigate?.()
              }}
              className={itemClass}
            >
              <User className="h-4 w-4" />
              Minha conta
            </Link>
            <button type="button" onClick={theme.toggle} className={itemClass}>
              <theme.Icon className="h-4 w-4" />
              {theme.label}
            </button>
            <div className="my-1.5 border-t border-gray-200 dark:border-gray-700" />
            <button type="button" onClick={onLogout} className={itemClass}>
              <LogOut className="h-4 w-4" />
              Sair
            </button>
          </div>,
          document.body
        )}
    </>
  )
}
