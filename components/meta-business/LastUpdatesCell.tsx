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

// Título de cada alteração: "↑ Orçamento +30% (R$ 77,05 → R$ 100,16)". Ligar/pausar não é mais registrado.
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
  return { text: 'Alteração', tone: 'neutral' }
}

const TONE_CLASS: Record<Tone, string> = {
  up: 'text-green-600 dark:text-green-400',
  down: 'text-amber-600 dark:text-amber-400', // redução = amarelo (aumento = verde), como na Deu ROI
  neutral: 'text-gray-900 dark:text-white'
}

// Coluna "Última atualização": a alteração mais recente feita pelo vmetrics (orçamento ou lance) em
// SEMPRE 3 linhas, todas do mesmo tamanho e sem quebra (a largura da coluna se ajusta ao texto):
//   1) título da mudança  2) gasto e lucro do dia no momento  3) vendas · ROAS · data/hora.
// Valores monetários seguem a moeda de exibição escolhida (BRL/USD), convertidos pela moeda da conta
// de cada registro. ROAS = receita ÷ gasto.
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

  // Um registro por campanha/conjunto (o mais recente sobrescreve o anterior).
  const s = snapshots[0]
  const headline = headlineOf(s, money)
  // Vindo do histórico da Meta (feito fora do vmetrics): só de → para e horário, sem números do momento.
  const external = s.detail?.external === true
  const unavailable = s.spend === null

  return (
    <div
      className="flex flex-col text-[11px] leading-[1.25] whitespace-nowrap"
      title={`${formatDateTime(s.created_at, true)} — ${headline.text}`}
    >
      <div className={`font-semibold ${TONE_CLASS[headline.tone]}`}>{headline.text}</div>
      <div className="text-gray-500 dark:text-gray-400">
        {external
          ? `Alterado fora do vmetrics${s.detail?.app ? ` · ${s.detail.app}` : ''}`
          : unavailable
            ? 'Dados do momento indisponíveis'
            : `Gasto ${money(s.spend, s.currency)} · Lucro ${money(s.profit, s.currency)}`}
      </div>
      <div className="flex items-center gap-1 text-gray-500 dark:text-gray-400">
        {!unavailable && !external && (
          <span>
            {s.sales ?? 0} {s.sales === 1 ? 'venda' : 'vendas'} · ROAS {roasText(s.roi)} ·
          </span>
        )}
        <Clock className="w-2.5 h-2.5" />
        <span>{formatDateTime(s.created_at)}</span>
      </div>
    </div>
  )
}
