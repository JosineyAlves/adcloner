'use client'

import { Clock } from 'lucide-react'
import { useCurrency } from '@/contexts/CurrencyContext'

// Mesmo formato do que a API devolve em /api/meta-business/change-snapshots (lib/change-snapshots.ts).
export interface ChangeSnapshot {
  id: string
  action: 'budget' | 'status' | 'bid'
  detail: Record<string, any> | null
  currency: string | null
  spend: number | null
  profit: number | null
  sales: number | null
  roi: number | null
  created_at: string
}

const VISIBLE_ENTRIES = 3

function formatDateTime(iso: string, withYear = false): string {
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      ...(withYear ? { year: 'numeric' as const } : {}),
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    })
      .format(new Date(iso))
      .replace(', ', ' ')
  } catch {
    return iso
  }
}

type Tone = 'up' | 'down' | 'neutral'

interface Headline {
  text: string
  tone: Tone
}

// Título de cada alteração: "↑ Orçamento +30% (R$ 77,05 → R$ 100,16)", "▶ Ativado", "⏸ Pausado".
// Sem o valor anterior (registros antigos) mostra só o novo valor, sem seta nem %.
function headlineOf(s: ChangeSnapshot, money: (v: number | null, c: string | null) => string): Headline {
  const d = s.detail || {}
  if (s.action === 'budget' || s.action === 'bid') {
    const label = s.action === 'bid' ? 'Lance' : d.budgetType === 'lifetime' ? 'Orçamento total' : 'Orçamento'
    const next = s.action === 'bid' ? d.bidAmount : d.budget
    const prev = typeof d.previous === 'number' ? d.previous : null
    if (typeof next !== 'number') return { text: `${label} alterado`, tone: 'neutral' }
    if (prev === null || prev <= 0) return { text: `${label} → ${money(next, s.currency)}`, tone: 'neutral' }
    const pct = ((next - prev) / prev) * 100
    const rounded = Math.round(pct)
    const sign = rounded > 0 ? '+' : ''
    return {
      text: `${pct >= 0 ? '↑' : '↓'} ${label} ${sign}${rounded}% (${money(prev, s.currency)} → ${money(next, s.currency)})`,
      tone: pct > 0 ? 'up' : pct < 0 ? 'down' : 'neutral'
    }
  }
  if (d.status === 'ACTIVE') return { text: '▶ Ativado', tone: 'up' }
  if (d.status === 'PAUSED') return { text: '⏸ Pausado', tone: 'down' }
  if (d.status === 'ARCHIVED') return { text: 'Arquivado', tone: 'neutral' }
  return { text: 'Status alterado', tone: 'neutral' }
}

const TONE_CLASS: Record<Tone, string> = {
  up: 'text-green-600 dark:text-green-400',
  down: 'text-red-600 dark:text-red-400',
  neutral: 'text-gray-900 dark:text-white'
}

// Coluna "Última atualização": para cada alteração feita pelo vmetrics (orçamento, ligar/pausar,
// lance), o título da mudança e os números exatos do dia naquele instante — gasto, lucro, vendas e
// ROAS (receita ÷ gasto). Valores monetários seguem a moeda de exibição escolhida (BRL/USD),
// convertidos pela moeda da conta de cada registro.
export default function LastUpdatesCell({ snapshots }: { snapshots?: ChangeSnapshot[] }) {
  const { convertMoney, formatMoney, activeCurrency } = useCurrency()

  if (!snapshots || snapshots.length === 0) {
    return <span className="text-sm text-gray-400 dark:text-gray-500">N/A</span>
  }

  // Negativo no padrão da referência: "R$ -2,57" (e não "-R$ 2,57").
  const money = (value: number | null, currency: string | null) => {
    if (value === null) return '—'
    const converted = convertMoney(value, (currency || 'USD').toUpperCase())
    return converted < 0 ? formatMoney(Math.abs(converted)).replace(/(\d)/, '-$1') : formatMoney(converted)
  }
  const locale = activeCurrency === 'BRL' ? 'pt-BR' : 'en-US'
  const roasText = (roi: number | null) =>
    roi === null ? '—' : roi.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

  const tooltip = snapshots
    .map((s) => `${formatDateTime(s.created_at, true)} — ${headlineOf(s, money).text}`)
    .join('\n')

  return (
    <div className="flex flex-col gap-2.5 py-1 text-xs leading-snug" title={tooltip}>
      {snapshots.slice(0, VISIBLE_ENTRIES).map((s) => {
        const headline = headlineOf(s, money)
        return (
          <div key={s.id} className="whitespace-normal">
            <div className={`font-semibold ${TONE_CLASS[headline.tone]}`}>{headline.text}</div>
            {s.spend === null ? (
              <div className="text-gray-500 dark:text-gray-400">Dados do momento indisponíveis</div>
            ) : (
              <>
                <div className="text-gray-500 dark:text-gray-400">
                  Gasto {money(s.spend, s.currency)}
                  <span className="mx-1">·</span>
                  Lucro {money(s.profit, s.currency)}
                </div>
                <div className="flex flex-wrap items-center gap-x-1 text-gray-500 dark:text-gray-400">
                  <span>{s.sales ?? 0} {s.sales === 1 ? 'venda' : 'vendas'}</span>
                  <span>·</span>
                  <span>ROAS {roasText(s.roi)}</span>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {formatDateTime(s.created_at)}
                  </span>
                </div>
              </>
            )}
            {s.spend === null && (
              <div className="mt-0.5 flex items-center gap-1 text-gray-500 dark:text-gray-400">
                <Clock className="w-3 h-3" />
                {formatDateTime(s.created_at)}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
