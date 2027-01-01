'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useCurrency } from '@/contexts/CurrencyContext'
import { presetToRange } from '@/lib/display-currency'

// Order bump e upsell por campanha/conjunto/anúncio (vendas recebidas por postback, não a Meta).
// `decorate` acrescenta as colunas a uma linha da tabela já convertida para a moeda de exibição.
// Sem acesso (fora de SALES_NOTIFY_EMAILS) ou sem dados carregados, a linha fica como está ("-").

type ByCurrency = Record<string, number>
interface Bucket {
  bumpBase: number
  upsellBase: number
  bumps: number
  bumpRevenue: ByCurrency
  upsells: number
  upsellRevenue: ByCurrency
}
interface Attribution {
  byCampaign: Record<string, Bucket>
  byAdset: Record<string, Bucket>
  byAd: Record<string, Bucket>
}

export type SalesAttributionLevel = 'campaigns' | 'adsets' | 'ads'

export function useSalesAttribution(datePreset: string, customRange?: { since: string; until: string }) {
  const { convertMoney } = useCurrency()
  const [attribution, setAttribution] = useState<Attribution | null>(null)
  const { since, until } = useMemo(() => presetToRange(datePreset, customRange), [datePreset, customRange])

  useEffect(() => {
    let cancelled = false
    fetch(`/api/meta-business/sales-attribution?since=${since}&until=${until}`, { credentials: 'include' })
      .then(async (res) => {
        const data = await res.json().catch(() => null)
        if (cancelled) return
        setAttribution(res.ok && data && data.allowed !== false ? data.attribution ?? null : null)
      })
      .catch(() => !cancelled && setAttribution(null))
    return () => {
      cancelled = true
    }
  }, [since, until])

  const decorate = useCallback(
    <T extends { id: string }>(level: SalesAttributionLevel, item: T): T => {
      if (!attribution) return item
      const map = level === 'campaigns' ? attribution.byCampaign : level === 'adsets' ? attribution.byAdset : attribution.byAd
      const b = map[item.id]
      const sum = (m: ByCurrency) => Object.entries(m).reduce((t, [cur, v]) => t + convertMoney(v, cur), 0)
      const bumpBase = b?.bumpBase ?? 0
      const upsellBase = b?.upsellBase ?? 0
      const bumps = b?.bumps ?? 0
      const upsells = b?.upsells ?? 0
      return {
        ...item,
        order_bump_base: bumpBase,
        upsell_base: upsellBase,
        order_bumps: bumps,
        order_bump_revenue: b ? sum(b.bumpRevenue) : 0,
        order_bump_rate: bumpBase > 0 ? (bumps / bumpBase) * 100 : 0,
        upsells,
        upsell_revenue: b ? sum(b.upsellRevenue) : 0,
        upsell_rate: upsellBase > 0 ? (upsells / upsellBase) * 100 : 0,
      }
    },
    [attribution, convertMoney]
  )

  return { decorate, loaded: attribution !== null }
}
