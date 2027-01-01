/**
 * Order bumps (Greenn): estatísticas para o card do Dashboard.
 *
 * A Greenn manda o bump como uma venda SEPARADA com `sale_bump_id` = nº da venda principal; o
 * adaptador (lib/platforms/greenn.ts) grava isso em raw->>bump_of_order. Aqui só agregamos.
 * Valores = COMISSÃO líquida (commission_cents), por moeda — a conversão para a moeda de exibição
 * é feita no cliente. ⚠️ Server-only.
 */

import { getSupabaseAdmin } from './supabase-admin'

type ByCurrency = Record<string, number>

export interface OrderBumpStats {
  /** Nº de order bumps vendidos no período. */
  bumps: number
  /** Vendas principais (não-bump) das plataformas que informam bump (hoje: Greenn). */
  mainSales: number
  /** Comissão líquida dos bumps, por moeda (em unidades, não centavos). */
  bumpCommission: ByCurrency
  /** Upsells vendidos no período (venda marcada como is_upsell). */
  upsells: number
  /** Vendas principais de plataformas que informam upsell (Greenn e H&W) — base da taxa de upsell. */
  upsellBase: number
  /** Comissão líquida dos upsells, por moeda. */
  upsellCommission: ByCurrency
  /** Comissão líquida de TODAS as vendas do período (para a % do bump no total), por moeda. */
  totalCommission: ByCurrency
  /** Por produto do bump. */
  byBumpProduct: { name: string; count: number; commission: ByCurrency }[]
  /** Em qual produto principal o bump foi vendido (quantidade). */
  byMainProduct: { name: string; count: number }[]
}

const PAGE = 1000
const MAX_ROWS = 20000

// Brasília é UTC-3 fixo (sem horário de verão desde 2019).
const dayStart = (d: string) => `${d}T00:00:00-03:00`
const dayEnd = (d: string) => `${d}T23:59:59.999-03:00`

const add = (m: ByCurrency, cur: string, v: number) => {
  m[cur] = (m[cur] || 0) + v
}

export async function getOrderBumpStats(userId: string, since: string, until: string): Promise<OrderBumpStats> {
  const sb = getSupabaseAdmin()
  const rows: any[] = []
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await sb
      .from('hw_sales')
      .select('order_number, provider, currency, commission_cents, product_name, bump_of:raw->>bump_of_order, upsell:raw->>is_upsell')
      .eq('user_id', userId)
      .eq('is_test', false)
      .gte('received_at', dayStart(since))
      .lte('received_at', dayEnd(until))
      .order('received_at', { ascending: true })
      .range(from, from + PAGE - 1)
    if (error) throw new Error(error.message)
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE) break
  }

  // Produto de cada venda principal (para "vendido junto com"). Um bump cuja venda principal caiu
  // fora do período (virada de dia) é buscado à parte.
  const productByOrder = new Map<string, string>()
  for (const r of rows) if (!r.bump_of) productByOrder.set(String(r.order_number), r.product_name || 'Sem nome')
  const missingParents = Array.from(new Set(rows.filter((r) => r.bump_of && !productByOrder.has(String(r.bump_of))).map((r) => String(r.bump_of))))
  if (missingParents.length > 0) {
    const { data } = await sb
      .from('hw_sales')
      .select('order_number, product_name')
      .eq('user_id', userId)
      .in('order_number', missingParents)
    for (const r of data ?? []) productByOrder.set(String(r.order_number), r.product_name || 'Sem nome')
  }

  const stats: OrderBumpStats = {
    bumps: 0, mainSales: 0, bumpCommission: {}, upsells: 0, upsellBase: 0, upsellCommission: {}, totalCommission: {}, byBumpProduct: [], byMainProduct: [],
  }
  const bumpProducts = new Map<string, { name: string; count: number; commission: ByCurrency }>()
  const mainProducts = new Map<string, number>()

  for (const r of rows) {
    const cur = String(r.currency || 'BRL').toUpperCase()
    const value = Number(r.commission_cents || 0) / 100
    add(stats.totalCommission, cur, value)
    if (r.bump_of) {
      stats.bumps += 1
      add(stats.bumpCommission, cur, value)
      const name = r.product_name || 'Sem nome'
      const p = bumpProducts.get(name) || { name, count: 0, commission: {} }
      p.count += 1
      add(p.commission, cur, value)
      bumpProducts.set(name, p)
      const parent = productByOrder.get(String(r.bump_of)) || 'Venda principal fora do período'
      mainProducts.set(parent, (mainProducts.get(parent) || 0) + 1)
    } else if (r.upsell === '1') {
      stats.upsells += 1
      add(stats.upsellCommission, cur, value)
    } else {
      if (r.provider === 'greenn') stats.mainSales += 1
      if (r.provider === 'greenn' || r.provider === 'hw') stats.upsellBase += 1
    }
  }

  stats.byBumpProduct = Array.from(bumpProducts.values()).sort((a, b) => b.count - a.count)
  stats.byMainProduct = Array.from(mainProducts.entries()).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count)
  return stats
}
