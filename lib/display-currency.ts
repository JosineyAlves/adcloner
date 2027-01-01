/**
 * Moeda de EXIBIÇÃO das métricas (só front-end, nada aqui é enviado para a Meta).
 *
 * A Graph API sempre devolve valores monetários na moeda da própria conta de anúncio. Para o
 * painel mostrar tudo na mesma moeda (ex.: contas em US$ exibidas em R$), cada item é convertido
 * ANTES de somar totais — ver contexts/CurrencyContext.tsx.
 */

// Campos monetários dos itens de conta/campanha/conjunto/anúncio (ver lib/types.ts). Impressões,
// cliques, CTR, frequência, ROAS e contagens NÃO entram: não são dinheiro.
export const MONETARY_FIELDS = [
  'spend',
  'cpm',
  'cpc',
  'cost_per_unique_click',
  'cost_per_unique_inline_link_click',
  'cost_per_conversion',
  'cost_per_initiate_checkout',
  'cost_per_action_type',
  'cost_per_inline_link_click',
  'cost_per_landing_page_view',
  'cost_per_ad_click',
  'cost_per_outbound_click',
  'cost_per_unique_outbound_click',
  'cost_per_thruplay',
  'average_ticket',
  'arpu',
  'revenue_per_click',
  'cost_per_add_to_cart',
  'cost_per_view_content',
  'cost_per_messaging_conversation',
  'cost_per_messaging_new_contact',
  'cost_per_15_sec_video_view',
  'cost_per_2_sec_continuous_video_view',
  'conversion_values',
  'daily_budget',
  'lifetime_budget',
  'bid_amount',
  'amount_spent',
  'balance',
  'spend_cap'
] as const

// Campos que o usuário EDITA (enviados à Meta): o valor nativo fica guardado em `native_<campo>`.
const EDITABLE_FIELDS = ['daily_budget', 'lifetime_budget', 'bid_amount'] as const

export type DisplayCurrency = 'USD' | 'BRL'

/** "act_123" e "123" viram "123" — para casar o account_id dos itens com a lista de contas. */
export function normalizeAccountId(id: string | null | undefined): string {
  return String(id ?? '').replace(/^act_/, '')
}

/**
 * Devolve uma cópia do item com os campos monetários multiplicados por `factor`.
 * Guarda `original_currency` (moeda da conta) e, para orçamento/lance, o valor nativo em
 * `native_*`, que é o que os editores devem mostrar e enviar à Meta.
 */
export function convertItemMoney<T extends Record<string, any>>(
  item: T,
  factor: number,
  nativeCurrency: string
): T {
  const out: Record<string, any> = { ...item, original_currency: nativeCurrency }
  for (const field of EDITABLE_FIELDS) {
    if (typeof item[field] === 'number') out[`native_${field}`] = item[field]
  }
  if (factor !== 1) {
    for (const field of MONETARY_FIELDS) {
      const value = item[field]
      if (typeof value === 'number') out[field] = value * factor
    }
  }
  // Lucro = receita − gasto, calculado DEPOIS da conversão (os dois já na moeda de exibição).
  // Como é uma diferença, a soma das linhas no rodapé de totais também fecha certo.
  if (typeof out.spend === 'number' && typeof out.conversion_values === 'number') {
    out.profit = out.conversion_values - out.spend
  }
  return out as T
}

const formatterCache = new Map<string, Intl.NumberFormat>()
function getFormatter(locale: string, currency: string): Intl.NumberFormat {
  const key = `${locale}|${currency}`
  let f = formatterCache.get(key)
  if (!f) {
    f = new Intl.NumberFormat(locale, { style: 'currency', currency })
    formatterCache.set(key, f)
  }
  return f
}

/** R$ no padrão brasileiro; as demais moedas no padrão en-US (US$ -> "$1,234.56"). */
export function formatMoneyValue(value: number, currency: string): string {
  const cur = (currency || 'USD').toUpperCase()
  try {
    return getFormatter(cur === 'BRL' ? 'pt-BR' : 'en-US', cur).format(value)
  } catch {
    return `${cur} ${value.toFixed(2)}`
  }
}

export function formatCountValue(value: number, currency: string): string {
  return new Intl.NumberFormat((currency || '').toUpperCase() === 'BRL' ? 'pt-BR' : 'en-US').format(value)
}

/** Período do filtro de data (preset da Meta ou intervalo personalizado) -> AAAA-MM-DD (horário de Brasília). */
export function presetToRange(
  datePreset: string,
  customRange?: { since: string; until: string }
): { since: string; until: string } {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' })
  const toDate = (d: Date) => fmt.format(d)
  const today = new Date()
  const shift = (days: number) => {
    const d = new Date(today)
    d.setUTCDate(d.getUTCDate() + days)
    return toDate(d)
  }
  const [y, m] = toDate(today).split('-').map(Number)
  const dowName = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', weekday: 'short' }).format(today)
  const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(dowName)
  const t = toDate(today)

  switch (datePreset) {
    case 'custom':
      return customRange ? { since: customRange.since, until: customRange.until } : { since: t, until: t }
    case 'yesterday':
      return { since: shift(-1), until: shift(-1) }
    case 'last_3d':
      return { since: shift(-3), until: shift(-1) }
    case 'last_7d':
      return { since: shift(-7), until: shift(-1) }
    case 'last_14d':
      return { since: shift(-14), until: shift(-1) }
    case 'last_28d':
      return { since: shift(-28), until: shift(-1) }
    case 'last_30d':
      return { since: shift(-30), until: shift(-1) }
    case 'last_90d':
      return { since: shift(-90), until: shift(-1) }
    case 'this_week_mon_today':
      return { since: shift(-((dow + 6) % 7)), until: t }
    case 'this_week_sun_today':
      return { since: shift(-dow), until: t }
    case 'last_week_mon_sun': {
      const start = -((dow + 6) % 7) - 7
      return { since: shift(start), until: shift(start + 6) }
    }
    case 'this_month':
      return { since: `${y}-${String(m).padStart(2, '0')}-01`, until: t }
    case 'last_month': {
      const lastMonthEnd = new Date(Date.UTC(y, m - 1, 0))
      const lastMonthStart = new Date(Date.UTC(y, m - 2, 1))
      return { since: lastMonthStart.toISOString().slice(0, 10), until: lastMonthEnd.toISOString().slice(0, 10) }
    }
    case 'maximum':
      return { since: shift(-90), until: t }
    case 'today':
    default:
      return { since: t, until: t }
  }
}
