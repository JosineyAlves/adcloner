'use client'

import { useEffect, useMemo, useState } from 'react'
import { useCurrency } from '@/contexts/CurrencyContext'
import { presetToRange } from '@/lib/display-currency'

// Order bumps do período (hoje só a Greenn informa bump) para os cards do Dashboard. Vem das
// vendas recebidas por postback (hw_sales) — valores em COMISSÃO líquida, não o bruto da Meta.
// `allowed` = false (ou ainda não carregou) => o Dashboard não mostra os cards. Mesmo acesso das
// notificações de venda (SALES_NOTIFY_EMAILS).

type ByCurrency = Record<string, number>
interface Stats {
  bumps: number
  mainSales: number
  bumpCommission: ByCurrency
  upsells?: number
  upsellBase?: number
  upsellCommission?: ByCurrency
  totalCommission: ByCurrency
}

export interface OrderBumpSummary {
  bumps: number
  mainSales: number
  /** Comissão líquida dos bumps na moeda de exibição. */
  revenue: number
  /** bumps ÷ vendas principais (%), null sem vendas principais. */
  rate: number | null
  /** % da comissão total que veio dos bumps, null sem comissão. */
  share: number | null
  /** Upsells vendidos (0 enquanto a plataforma não marcar upsell). */
  upsells: number
  /** Comissão líquida dos upsells na moeda de exibição. */
  upsellRevenue: number
  /** Vendas principais que podem ter upsell (base da taxa). */
  upsellBase: number
  /** upsells ÷ vendas principais (%), null sem vendas principais. */
  upsellRate: number | null
  /** % da comissão total que veio dos upsells, null sem comissão. */
  upsellShare: number | null
}

export function useOrderBumps(datePreset: string, customRange?: { since: string; until: string }) {
  const { convertMoney } = useCurrency()
  const [stats, setStats] = useState<Stats | null>(null)
  const [allowed, setAllowed] = useState(false)
  const [loading, setLoading] = useState(true)
  const { since, until } = useMemo(() => presetToRange(datePreset, customRange), [datePreset, customRange])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    fetch(`/api/dashboard/order-bumps?since=${since}&until=${until}`, { credentials: 'include' })
      .then(async (res) => {
        const data = await res.json().catch(() => null)
        if (cancelled) return
        if (!res.ok || !data || data.allowed === false) {
          setAllowed(false)
          setStats(null)
          return
        }
        setAllowed(true)
        setStats(data.stats ?? null)
      })
      .catch(() => !cancelled && setAllowed(false))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [since, until])

  const summary = useMemo<OrderBumpSummary | null>(() => {
    if (!stats) return null
    const sum = (m: ByCurrency) => Object.entries(m).reduce((t, [cur, v]) => t + convertMoney(v, cur), 0)
    const revenue = sum(stats.bumpCommission)
    const total = sum(stats.totalCommission)
    const upsellRevenue = sum(stats.upsellCommission ?? {})
    return {
      bumps: stats.bumps,
      mainSales: stats.mainSales,
      revenue,
      rate: stats.mainSales > 0 ? (stats.bumps / stats.mainSales) * 100 : null,
      share: total > 0 ? (revenue / total) * 100 : null,
      upsells: stats.upsells ?? 0,
      upsellRevenue,
      upsellBase: stats.upsellBase ?? 0,
      upsellRate: (stats.upsellBase ?? 0) > 0 ? ((stats.upsells ?? 0) / (stats.upsellBase ?? 0)) * 100 : null,
      upsellShare: total > 0 ? (upsellRevenue / total) * 100 : null,
    }
  }, [stats, convertMoney])

  return { allowed, loading, summary }
}
