'use client'

import { useMemo } from 'react'
import { RefreshCw } from 'lucide-react'
import type { HourlyFunnelRow } from './HoursWithoutSalesChart'

// Card "Vendas por Hora" do Dashboard: uma coluna por hora (00h–23h, horário de Brasília) com a
// receita do período, somada por hora do dia. Usa os mesmos dados do gráfico "Horas sem Venda"
// (/api/meta-business/hourly-funnel), então os dois ficam no mesmo fuso e batem entre si.
// Cor única (a de marca): o que importa é a altura; a hora de pico fica em tom mais forte e é a
// única com o valor escrito em cima — o resto aparece ao passar o mouse.

interface Props {
  rows: HourlyFunnelRow[]
  loading: boolean
  valueFormatter: (value: number) => string
  /** Alguma conta atingiu o limite de requisições da Meta — dados podem estar incompletos. */
  incomplete?: boolean
}

const HOURS = Array.from({ length: 24 }, (_, i) => i)
const hh = (h: number) => `${String(h).padStart(2, '0')}h`
const CHART_HEIGHT = 128 // px

export default function HourlySalesColumns({ rows, loading, valueFormatter, incomplete }: Props) {
  const slots = useMemo(() => {
    const byHour = HOURS.map((hour) => ({ hour, revenue: 0, spend: 0, sales: 0 }))
    for (const row of rows) {
      const slot = byHour[row.hour]
      if (!slot) continue
      slot.revenue += row.conversionValues
      slot.spend += row.spend
      slot.sales += row.conversions
    }
    return byHour
  }, [rows])

  const maxRevenue = Math.max(...slots.map((s) => s.revenue), 0)
  const totalRevenue = slots.reduce((t, s) => t + s.revenue, 0)
  const peak = maxRevenue > 0 ? slots.find((s) => s.revenue === maxRevenue) : undefined

  if (loading) {
    return (
      <div className="flex items-center justify-center h-32">
        <RefreshCw className="w-5 h-5 animate-spin text-gray-400" />
      </div>
    )
  }

  if (totalRevenue <= 0) {
    return (
      <div className="flex items-center justify-center h-32 text-sm text-gray-400 dark:text-gray-500">
        Sem dados no período selecionado
      </div>
    )
  }

  return (
    <div>
      <div className="flex items-end gap-[3px]" style={{ height: CHART_HEIGHT + 16 }}>
        {slots.map((slot) => {
          const isPeak = peak?.hour === slot.hour
          const barHeight = slot.revenue > 0 ? Math.max((slot.revenue / maxRevenue) * CHART_HEIGHT, 3) : 0
          return (
            <div
              key={slot.hour}
              title={`${hh(slot.hour)} (Brasília)\nReceita: ${valueFormatter(slot.revenue)}\nGasto: ${valueFormatter(slot.spend)}\nVendas: ${Math.round(slot.sales)}`}
              className="group flex-1 min-w-0 flex flex-col items-center justify-end h-full"
            >
              {isPeak && (
                <span className="text-[10px] font-semibold text-gray-900 dark:text-white tabular-nums whitespace-nowrap mb-0.5">
                  {valueFormatter(slot.revenue)}
                </span>
              )}
              {slot.revenue > 0 ? (
                <div
                  className={`w-full rounded-t-sm transition-colors ${
                    isPeak ? 'bg-brand-600' : 'bg-brand-500/70 group-hover:bg-brand-500'
                  }`}
                  style={{ height: barHeight }}
                />
              ) : (
                <div className="w-full h-[2px] rounded-full bg-gray-200 dark:bg-gray-700" />
              )}
            </div>
          )
        })}
      </div>
      <div className="flex gap-[3px] mt-1.5">
        {slots.map((slot) => (
          <span
            key={slot.hour}
            className="flex-1 min-w-0 text-center text-[10px] leading-none text-gray-500 dark:text-gray-400 tabular-nums"
          >
            {slot.hour % 3 === 0 ? String(slot.hour).padStart(2, '0') : ''}
          </span>
        ))}
      </div>
      <p className="mt-3 text-[11px] text-gray-500 dark:text-gray-400">
        {peak && (
          <>
            Pico às <span className="font-medium text-gray-700 dark:text-gray-200">{hh(peak.hour)}</span> ·{' '}
            {((peak.revenue / totalRevenue) * 100).toFixed(0)}% da receita · horário de Brasília
          </>
        )}
        {incomplete && <span className="text-amber-600 dark:text-amber-400"> · dados incompletos (limite da Meta)</span>}
      </p>
    </div>
  )
}
