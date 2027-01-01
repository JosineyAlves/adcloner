/**
 * Order bump e upsell por campanha / conjunto / anúncio (colunas do Meta Ads).
 *
 * Fonte: vendas recebidas por postback (hw_sales), NÃO a Meta — a Meta só enxerga a compra do
 * pixel. A atribuição usa os IDs que vêm nas UTMs (`NOME|ID`). Valores = COMISSÃO líquida por
 * moeda (a conversão para a moeda de exibição é feita no cliente). Recurso restrito aos e-mails de
 * SALES_NOTIFY_EMAILS (ver a rota). ⚠️ Server-only.
 *
 *  - Order bump: venda com raw->>bump_of_order (Greenn manda o bump como venda separada).
 *  - Upsell: venda com raw->>is_upsell = '1' (ver detectUpsell em lib/platforms/common.ts).
 *  - Se o bump não trouxer IDs de campanha, herda os da venda principal.
 */

import { getSupabaseAdmin } from './supabase-admin'

type ByCurrency = Record<string, number>

export interface AttributionBucket {
  /** Vendas principais (nem bump nem upsell) que podem ter bump (Greenn) — base da taxa de bump. */
  bumpBase: number
  /** Vendas principais que podem ter upsell (H&W e Greenn) — base da taxa de upsell. */
  upsellBase: number
  bumps: number
  bumpRevenue: ByCurrency
  upsells: number
  upsellRevenue: ByCurrency
}

export interface SalesAttribution {
  byCampaign: Record<string, AttributionBucket>
  byAdset: Record<string, AttributionBucket>
  byAd: Record<string, AttributionBucket>
}

const PAGE = 1000
const MAX_ROWS = 20000
const BUMP_PROVIDERS = new Set(['greenn'])
const UPSELL_PROVIDERS = new Set(['hw', 'greenn'])

// Brasília é UTC-3 fixo (sem horário de verão desde 2019).
const dayStart = (d: string) => `${d}T00:00:00-03:00`
const dayEnd = (d: string) => `${d}T23:59:59.999-03:00`

const emptyBucket = (): AttributionBucket => ({ bumpBase: 0, upsellBase: 0, bumps: 0, bumpRevenue: {}, upsells: 0, upsellRevenue: {} })
const add = (m: ByCurrency, cur: string, v: number) => {
  m[cur] = (m[cur] || 0) + v
}

export async function getSalesAttribution(userId: string, since: string, until: string): Promise<SalesAttribution> {
  const sb = getSupabaseAdmin()
  const rows: any[] = []
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await sb
      .from('hw_sales')
      .select('order_number, provider, currency, commission_cents, campaign_id, adset_id, ad_id, bump_of:raw->>bump_of_order, upsell:raw->>is_upsell')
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

  // IDs da venda principal, para o bump que chegou sem UTM.
  const idsByOrder = new Map<string, { c: string | null; s: string | null; a: string | null }>()
  for (const r of rows) idsByOrder.set(String(r.order_number), { c: r.campaign_id, s: r.adset_id, a: r.ad_id })

  const out: SalesAttribution = { byCampaign: {}, byAdset: {}, byAd: {} }
  const bucket = (map: Record<string, AttributionBucket>, id: string | null | undefined) => {
    if (!id) return null
    return (map[id] ||= emptyBucket())
  }

  for (const r of rows) {
    const parent = r.bump_of ? idsByOrder.get(String(r.bump_of)) : undefined
    const campaignId = r.campaign_id || parent?.c || null
    const adsetId = r.adset_id || parent?.s || null
    const adId = r.ad_id || parent?.a || null
    const targets = [bucket(out.byCampaign, campaignId), bucket(out.byAdset, adsetId), bucket(out.byAd, adId)].filter(Boolean) as AttributionBucket[]
    const cur = String(r.currency || 'BRL').toUpperCase()
    const value = Number(r.commission_cents || 0) / 100

    if (r.bump_of) {
      for (const b of targets) {
        b.bumps += 1
        add(b.bumpRevenue, cur, value)
      }
    } else if (r.upsell === '1') {
      for (const b of targets) {
        b.upsells += 1
        add(b.upsellRevenue, cur, value)
      }
    } else {
      for (const b of targets) {
        if (BUMP_PROVIDERS.has(r.provider)) b.bumpBase += 1
        if (UPSELL_PROVIDERS.has(r.provider)) b.upsellBase += 1
      }
    }
  }
  return out
}
