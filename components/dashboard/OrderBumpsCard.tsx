'use client'

import { useEffect, useMemo, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import BreakdownBarChart from '@/components/dashboard/BreakdownBarChart'
import { useCurrency } from '@/contexts/CurrencyContext'
import { presetToRange } from '@/lib/display-currency'

// Card "Order Bumps" do Dashboard (hoje só a Greenn informa bump). Os números vêm das vendas
// recebidas por postback (hw_sales) — são COMISSÃO líquida, não o valor bruto da Meta — por isso
// ficam num bloco à parte. Só aparece para quem tem as notificações de venda liberadas.

type ByCurrency = Record<string, number>
interface Stats {
  bumps: number
  mainSales: number
  bumpCommission: ByCurrency
  totalCommission: ByCurrency
  byBumpProduct: { name: string; count: number; commission: ByCurrency }[]
  byMainProduct: { name: string; count: number }[]
}

interface Props {
  datePreset: string
  customRange?: { since: string; until: string }
}

export default function OrderBumpsCard({ datePreset, customRange }: Props) {
  const { convertMoney, formatMoney } = useCurrency()
  const [stats, setStats] = useState<Stats | null>(null)
  const [allowed, setAllowed] = useState<boolean | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  const { since, until } = useMemo(() => presetToRange(datePreset, customRange), [datePreset, customRange])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setFailed(false)
    fetch(`/api/dashboard/order-bumps?since=${since}&until=${until}`, { credentials: 'include' })
      .then(async (res) => {
        const data = await res.json().catch(() => null)
        if (cancelled) return
        if (!res.ok || !data) return setFailed(true)
        setAllowed(data.allowed !== false)
        setStats(data.stats ?? null)
      })
      .catch(() => !cancelled && setFailed(true))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [since, until])

  const sum = (m: ByCurrency) => Object.entries(m).reduce((t, [cur, v]) => t + convertMoney(v, cur), 0)

  const view = useMemo(() => {
    if (!stats) return null
    const bumpRevenue = sum(stats.bumpCommission)
    const total = sum(stats.totalCommission)
    return {
      bumpRevenue,
      share: total > 0 ? (bumpRevenue / total) * 100 : null,
      rate: stats.mainSales > 0 ? (stats.bumps / stats.mainSales) * 100 : null,
      byProduct: stats.byBumpProduct.map((p) => ({ label: p.name, value: sum(p.commission), secondaryLabel: `${p.count}×` })),
      byMain: stats.byMainProduct.map((p) => ({ label: p.name, value: p.count })),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stats, convertMoney])

  if (allowed === false) return null

  const pct = (v: number | null) => (v === null ? '—' : `${v.toFixed(1).replace('.', ',')}%`)

  return (
    <section>
      <h2 className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-3">Order Bumps</h2>
      <div className="card p-4">
        {loading ? (
          <div className="flex items-center justify-center h-32">
            <RefreshCw className="w-5 h-5 animate-spin text-gray-400" />
          </div>
        ) : failed || !stats || !view ? (
          <div className="flex items-center justify-center h-32 text-sm text-gray-400 dark:text-gray-500">
            Não foi possível carregar os order bumps
          </div>
        ) : stats.bumps === 0 ? (
          <div className="flex items-center justify-center h-32 text-sm text-gray-400 dark:text-gray-500">
            Nenhum order bump no período selecionado
          </div>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <Stat label="Order bumps" value={stats.bumps.toLocaleString('pt-BR')} />
              <Stat
                label="Taxa de aceitação"
                value={pct(view.rate)}
                hint={`${stats.bumps} bump(s) em ${stats.mainSales} venda(s) principal(is)`}
              />
              <Stat label="Comissão dos bumps" value={formatMoney(view.bumpRevenue)} hint="líquida, após taxas" />
              <Stat label="% da comissão total" value={pct(view.share)} />
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div>
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-3">Produto do bump</h3>
                <BreakdownBarChart data={view.byProduct} valueFormatter={formatMoney} maxItems={6} />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-3">Vendido junto com</h3>
                <BreakdownBarChart
                  data={view.byMain}
                  valueFormatter={(n) => `${n.toLocaleString('pt-BR')} bump(s)`}
                  maxItems={6}
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div>
      <div className="text-xs text-gray-500 dark:text-gray-400">{label}</div>
      <div className="text-xl font-semibold text-gray-900 dark:text-white tabular-nums">{value}</div>
      {hint && <div className="text-[11px] text-gray-400 dark:text-gray-500 mt-0.5">{hint}</div>}
    </div>
  )
}
