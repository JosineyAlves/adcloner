'use client'

import { Clock } from 'lucide-react'
import { useCurrency } from '@/contexts/CurrencyContext'
import { formatMoneyValue } from '@/lib/display-currency'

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

function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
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

function describeChange(s: ChangeSnapshot): string {
  const d = s.detail || {}
  const cur = s.currency || 'USD'
  if (s.action === 'budget') {
    const kind = d.budgetType === 'lifetime' ? 'total' : 'diário'
    return `Orçamento ${kind} alterado para ${typeof d.budget === 'number' ? formatMoneyValue(d.budget, cur) : '—'}`
  }
  if (s.action === 'bid') {
    return `Limite de lance alterado para ${typeof d.bidAmount === 'number' ? formatMoneyValue(d.bidAmount, cur) : '—'}`
  }
  const status = d.status === 'ACTIVE' ? 'ativado' : d.status === 'PAUSED' ? 'pausado' : d.status === 'ARCHIVED' ? 'arquivado' : 'alterado'
  return `Status ${status}`
}

// Coluna "Últ. atualização" (estilo Utmify): números exatos do dia no instante de cada alteração
// feita pelo vmetrics (orçamento, ligar/pausar, lance). Valores monetários seguem a moeda de
// exibição escolhida (BRL/USD), convertidos pela moeda da conta de cada registro.
export default function LastUpdatesCell({ snapshots }: { snapshots?: ChangeSnapshot[] }) {
  const { convertMoney, formatMoney, activeCurrency } = useCurrency()

  if (!snapshots || snapshots.length === 0) {
    return <span className="text-sm text-gray-400 dark:text-gray-500">N/A</span>
  }

  const money = (value: number | null, currency: string | null) =>
    value === null ? '—' : formatMoney(convertMoney(value, (currency || 'USD').toUpperCase()))
  const locale = activeCurrency === 'BRL' ? 'pt-BR' : 'en-US'
  const roiText = (roi: number | null) =>
    roi === null ? 'N/A' : roi.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

  const tooltip = snapshots
    .map((s) => `${formatDateTime(s.created_at)} — ${describeChange(s)}`)
    .join('\n')

  return (
    <div className="flex flex-col gap-2 py-1 text-xs leading-snug text-gray-900 dark:text-white" title={tooltip}>
      {snapshots.slice(0, VISIBLE_ENTRIES).map((s) => (
        <div key={s.id} className="whitespace-normal">
          {s.spend === null ? (
            <span className="text-gray-500 dark:text-gray-400">Dados do momento indisponíveis</span>
          ) : (
            <>
              <span><b>Gasto:</b> {money(s.spend, s.currency)}</span>
              <span className="text-gray-400"> | </span>
              <span><b>Lucro:</b> {money(s.profit, s.currency)}</span>
              <span className="text-gray-400"> | </span>
              <span><b>Vendas:</b> {s.sales ?? '—'}</span>
              <span className="text-gray-400"> | </span>
              <span><b>ROI:</b> {roiText(s.roi)}</span>
            </>
          )}
          <div className="mt-0.5 flex items-center gap-1 text-gray-500 dark:text-gray-400">
            <Clock className="w-3 h-3" />
            {formatDateTime(s.created_at)}
          </div>
        </div>
      ))}
    </div>
  )
}
