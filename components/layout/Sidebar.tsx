'use client'

import { useState, useEffect, useLayoutEffect } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { motion, AnimatePresence } from 'framer-motion'
import {
  LayoutDashboard,
  Facebook,
  Link2,
  Bell,
  ChevronsLeft,
  ChevronsRight,
  X
} from 'lucide-react'
import toast from 'react-hot-toast'
import AccountMenu from './AccountMenu'
import { createClient } from '@/lib/supabase/client'
import { readLocalCache, writeLocalCache, LOCAL_CACHE_KEYS } from '@/lib/local-storage-cache'
import { useSidebar } from '@/contexts/SidebarContext'
import { useSalesNotifyAccess } from '@/components/notifications/useSalesNotifyAccess'

// Sidebar — fundo escuro nos dois temas, para o símbolo e o item ativo aparecerem no verde da
// marca (#CEFF00; sobre fundo verde o símbolo verde sumiria). Suporta collapse (ícone-only, com tooltip)
// persistido em localStorage, sem alterar nenhuma rota existente.
//
// Mobile (< md): a versão fixa/colapsável abaixo não cabe numa tela de celular — vira um
// drawer off-canvas (escondida fora da tela, entra por cima do conteúdo quando aberta), sem o
// conceito de "collapse" (não faz sentido pra um menu que já começa escondido). O botão que abre
// o drawer mora no PageHeader (components/layout/PageHeader.tsx), e o estado aberto/fechado é
// compartilhado via contexts/SidebarContext.tsx — Sidebar e PageHeader são irmãos no layout de
// cada página, não pai/filho.
//
// "Templates" e "Configurações" seguem fora do menu (set/2026) — nenhuma das duas rotas tem
// uma página totalmente integrada ao fluxo atual; ver seção 36 do doc do projeto. Reintroduzir
// aqui quando essas telas existirem de fato.
//
// "Contas" (/accounts) segue fora do menu (set/2026) — duplicava a listagem de contas de
// anúncio já disponível em "Integrações". Ver seção 40 do doc do projeto.
const baseNavigation = [
  { name: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
  { name: 'Meta Ads', href: '/meta-ads-manager', icon: Facebook },
  { name: 'Integrações', href: '/meta-accounts', icon: Link2 },
]

// "Notificações" (vendas da H&W + push) é recurso restrito — só aparece para os e-mails liberados
// em SALES_NOTIFY_EMAILS (ver lib/sales-notifications.ts).
const notificationsItem = { name: 'Notificações', href: '/notificacoes', icon: Bell }

const COLLAPSE_STORAGE_KEY = 'vmetrics:sidebar-collapsed'

// A Sidebar é desmontada e remontada a cada troca de página (cada página renderiza a sua). Este valor
// em memória sobrevive a essas remontagens: o primeiro render da nova página já nasce com o estado
// certo (recolhida/expandida) em vez de nascer expandida e só depois recolher. Começa nulo no
// carregamento da página (o servidor não sabe a preferência; o primeiro render precisa bater com o HTML).
let collapsedMemo: boolean | null = null

// No servidor não existe layout effect (geraria aviso): lá usa o useEffect normal.
const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

export default function Sidebar() {
  const pathname = usePathname()
  const [collapsed, setCollapsed] = useState<boolean>(() => collapsedMemo ?? false)
  const [hydrated, setHydrated] = useState(false)
  const { mobileOpen, closeMobile } = useSidebar()
  useSalesNotifyAccess()
  // Notificações sempre é desenhado; o CSS o esconde de quem não tem acesso (globals.css).
  const navigation = [...baseNavigation, notificationsItem]

  // Lê a preferência salva só no client (evita mismatch de hidratação do Next). Layout effect: roda antes
  // da primeira pintura, então a sidebar recolhida não aparece expandida por um instante.
  useIsoLayoutEffect(() => {
    try {
      const saved = window.localStorage.getItem(COLLAPSE_STORAGE_KEY) === '1'
      collapsedMemo = saved
      setCollapsed(saved)
    } catch {
      // localStorage indisponível (ex.: modo privado) — segue expandida por padrão.
    }
  }, [])

  // A animação de largura (0,2 s) só liga depois desse primeiro ajuste, senão ele também "deslizaria".
  useEffect(() => {
    const t = setTimeout(() => setHydrated(true), 100)
    return () => clearTimeout(t)
  }, [])

  // Fecha o drawer mobile automaticamente ao trocar de rota — evita ter que fechar manualmente
  // depois de tocar num item do menu.
  useEffect(() => {
    closeMobile()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])

  // Nome/email de quem está logado, pro link "Minha Conta" abaixo (ver app/perfil/page.tsx) —
  // vem do auth.users do Supabase (sem tabela própria: usa user_metadata.full_name, o mesmo
  // campo que a página de perfil atualiza via supabase.auth.updateUser).
  //
  // Hidratado a partir do cache local (não de `null`): sem layout compartilhado por rota, a
  // Sidebar inteira é desmontada e remontada a cada navegação entre páginas — sem isso, esse
  // link sumia por um instante a cada troca de aba (o fetch no Supabase Auth é assíncrono, então
  // toda remontagem passava por um frame com `account` nulo antes de reaparecer). Com o cache, o
  // primeiro render já mostra o último nome conhecido; a busca abaixo só atualiza a tela (e o
  // cache) se algo tiver mudado de verdade.
  const [account, setAccount] = useState<{ name: string; email: string } | null>(() => {
    const cached = readLocalCache<{ name: string; email: string }>(LOCAL_CACHE_KEYS.sidebarAccount)
    return cached?.data ?? null
  })

  useEffect(() => {
    let active = true
    const supabase = createClient()
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!active || !user) return
      const fullName = (user.user_metadata as { full_name?: string } | null)?.full_name?.trim()
      const next = { name: fullName || user.email || 'Minha conta', email: user.email || '' }
      setAccount(next)
      writeLocalCache(LOCAL_CACHE_KEYS.sidebarAccount, next)
    })
    return () => {
      active = false
    }
  }, [])

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev
      collapsedMemo = next
      try {
        window.localStorage.setItem(COLLAPSE_STORAGE_KEY, next ? '1' : '0')
      } catch {
        // Sem persistência — a sessão atual ainda reflete a escolha do usuário.
      }
      return next
    })
  }

  const handleLogout = async () => {
    try {
      const response = await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include'
      })

      if (response.ok) {
        toast.success('Logout realizado com sucesso')
        window.location.href = '/login'
      } else {
        toast.error('Erro ao fazer logout')
      }
    } catch (error) {
      console.error('Logout error:', error)
      toast.error('Erro ao fazer logout')
    }
  }

  // Conteúdo de navegação compartilhado entre a sidebar desktop (colapsável) e o drawer mobile
  // (sempre "expandida", já que mobile não tem o conceito de collapse). `onNavigate` — quando
  // passado — é chamado ao clicar num link/botão de navegação (fecha o drawer no mobile).
  // overflow-y-auto só no drawer mobile (quando há onNavigate): no desktop, aplicar overflow
  // em só um eixo (overflow-y) faz o navegador forçar overflow-x pra "auto" também (é assim que
  // a spec de CSS Overflow resolve visible + não-visible combinados) — e isso criava uma barra de
  // rolagem horizontal indesejada na sidebar recolhida, porque os tooltips de hover (abaixo,
  // "absolute left-full", sempre no DOM mesmo com opacity-0) passam a contar como conteúdo que
  // "estoura" a largura da nav. O drawer mobile nunca renderiza esses tooltips (collapsedStyle
  // sempre false lá), então não tem esse risco — só ele precisa do scroll vertical mesmo.
  const renderNavLinks = (collapsedStyle: boolean, onNavigate?: () => void) => (
    <nav className={`flex-1 space-y-1 px-2.5 py-4 ${onNavigate ? 'overflow-y-auto' : ''}`}>
      {navigation.map((item) => {
        const isActive = pathname === item.href
        return (
          <Link
            key={item.name}
            href={item.href}
            onClick={onNavigate}
            title={collapsedStyle ? item.name : undefined}
            className={`group relative flex items-center rounded-ds-md text-sm font-medium transition-colors duration-150 ${
              item === notificationsItem ? 'sales-notify-only' : ''
            } ${
              collapsedStyle ? 'justify-center px-0 py-2.5' : 'px-3 py-2.5'
            } ${
              isActive
                ? 'bg-white/10 text-brand-500 font-semibold'
                : 'text-gray-400 hover:bg-white/5 hover:text-white'
            }`}
          >
            <item.icon className={`w-5 h-5 flex-shrink-0 ${collapsedStyle ? '' : 'mr-2.5'}`} />
            {!collapsedStyle && <span className="truncate">{item.name}</span>}

            {/* Tooltip no modo collapsed (só existe na versão desktop) */}
            {collapsedStyle && (
              <span className="pointer-events-none absolute left-full ml-2 whitespace-nowrap rounded-ds-sm bg-gray-700 px-2 py-1 text-xs font-medium text-white opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100 z-50">
                {item.name}
              </span>
            )}
          </Link>
        )
      })}
    </nav>
  )

  const renderAccountMenu = (collapsedStyle: boolean, onNavigate?: () => void) => (
    <AccountMenu
      name={account?.name ?? 'Minha conta'}
      compact={collapsedStyle}
      onNavigate={onNavigate}
      onLogout={handleLogout}
    />
  )

  return (
    <>
      {/* Drawer mobile — escondido fora da tela (translate-x-full) até mobileOpen virar true.
          Sempre no estilo "expandido" (sem collapse) e com espaço extra de toque (w-64) em
          relação aos 176px da versão desktop expandida. */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            key="mobile-sidebar-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="md:hidden fixed inset-0 z-40 bg-black/50"
            onClick={closeMobile}
            aria-hidden="true"
          />
        )}
      </AnimatePresence>

      <motion.div
        initial={false}
        animate={{ x: mobileOpen ? 0 : '-100%' }}
        transition={{ duration: 0.2, ease: 'easeInOut' }}
        className="md:hidden fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r-2 border-brand-500 bg-[#111111] shadow-xl"
        aria-hidden={!mobileOpen}
      >
        <div className="flex h-16 items-center justify-between px-4">
          <div className="flex min-w-0 items-center gap-2">
            <img src="/icon-logo-green.svg" alt="" className="h-8 w-8 flex-shrink-0" />
            <span className="truncate text-xl font-medium tracking-wide text-white">vmetrics</span>
          </div>
          <button
            onClick={closeMobile}
            aria-label="Fechar menu"
            className="flex h-8 w-8 items-center justify-center rounded-ds-md text-gray-400 hover:bg-white/5 hover:text-white transition-colors duration-150"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {renderNavLinks(false, closeMobile)}

        <div className="p-2.5 space-y-1">
          {renderAccountMenu(false, closeMobile)}
        </div>
      </motion.div>

      {/* Sidebar desktop — persistente, colapsável, comportamento inalterado. Escondida abaixo
          de md (o drawer acima assume nesse breakpoint). */}
      <motion.div
        initial={false}
        animate={{ width: collapsed ? 64 : 200 }}
        transition={{ duration: hydrated ? 0.2 : 0, ease: 'easeInOut' }}
        className="relative hidden md:flex h-full flex-col border-r-2 border-brand-500 bg-[#111111] flex-shrink-0 overflow-hidden"
      >
        {/* Logo/Brand — símbolo (icon-logo.svg) + nome em texto quando expandida; só o símbolo quando
            recolhida. */}
        <div className={`flex h-16 items-center ${collapsed ? 'justify-center px-0' : 'pl-4 pr-2'}`}>
          {collapsed ? (
            <img src="/icon-logo-green.svg" alt="vmetrics" className="w-9 h-9 flex-shrink-0" />
          ) : (
            <>
              <div className="flex min-w-0 items-center gap-2">
                <img src="/icon-logo-green.svg" alt="" className="h-8 w-8 flex-shrink-0" />
                <span className="truncate text-xl font-medium tracking-wide text-white">vmetrics</span>
              </div>
              <button
                onClick={toggleCollapsed}
                title="Recolher menu"
                aria-label="Recolher menu"
                className="ml-auto flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-ds-md text-gray-400 hover:bg-white/5 hover:text-white transition-colors duration-150"
              >
                <ChevronsLeft className="w-4 h-4" />
              </button>
            </>
          )}
        </div>

        {renderNavLinks(collapsed)}

        {/* Área inferior: perfil + collapse + logout */}
        <div className="p-2.5 space-y-1">
          {/* Recolhida não sobra espaço ao lado do símbolo: o botão de expandir fica aqui. */}
          {collapsed && (
            <button
              onClick={toggleCollapsed}
              title="Expandir menu"
              aria-label="Expandir menu"
              className="flex w-full items-center justify-center rounded-ds-md py-2.5 text-gray-400 hover:bg-white/5 hover:text-white transition-colors duration-150"
            >
              <ChevronsRight className="w-5 h-5 flex-shrink-0" />
            </button>
          )}

          {renderAccountMenu(collapsed)}
        </div>
      </motion.div>
    </>
  )
}
