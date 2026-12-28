/**
 * "Últ. atualização" (estilo Utmify): a cada alteração feita PELO vmetrics numa campanha/conjunto
 * (orçamento, ligar/pausar, lance), guarda os números exatos daquele instante — gasto, lucro,
 * vendas e ROI do dia — para o usuário comparar depois e saber se a mudança deu resultado.
 *
 * Os números vêm de uma consulta nova de insights (date_preset=today, no fuso da conta) disparada
 * ANTES de aplicar a alteração e gravada só se a Meta confirmar. Falha aqui nunca derruba a
 * alteração do usuário: tudo é best-effort.
 *
 * Definições (iguais às da Utmify): Lucro = receita − gasto; ROI = receita ÷ gasto (ex.: 1,97).
 * Vendas/receita usam a mesma extração das tabelas (campo `conversions`/`conversion_values`, com
 * fallback para a ação "purchase").
 */

import { getSupabaseAdmin } from './supabase-admin'

export type SnapshotEntity = 'campaign' | 'adset'
export type SnapshotAction = 'budget' | 'status' | 'bid'

export interface EntityMetrics {
  spend: number
  revenue: number
  sales: number
}

const PURCHASE_TYPES = [
  'omni_purchase',
  'onsite_web_purchase',
  'onsite_web_app_purchase',
  'offsite_conversion.fb_pixel_purchase',
  'web_in_store_purchase',
  'web_app_in_store_purchase',
  'purchase'
]

function purchaseValue(list: any): number {
  if (!Array.isArray(list)) return 0
  for (const type of PURCHASE_TYPES) {
    const item = list.find((x: any) => x.action_type === type)
    if (item) return parseFloat(item.value || '0') || 0
  }
  return 0
}

function sumList(list: any, parse: (v: string) => number): number {
  if (!list) return 0
  if (Array.isArray(list)) return list.reduce((t, a) => t + (parse(a?.value || '0') || 0), 0)
  return parse(String(list)) || 0
}

/** Insights de HOJE (fuso da conta) da campanha/conjunto. null = não deu para consultar. */
export function startMetricsCapture(entityId: string, accessToken: string): Promise<EntityMetrics | null> {
  const run = async (): Promise<EntityMetrics | null> => {
    try {
      const url =
        `https://graph.facebook.com/v23.0/${encodeURIComponent(entityId)}/insights` +
        `?fields=spend,actions,action_values,conversions,conversion_values&date_preset=today` +
        `&access_token=${encodeURIComponent(accessToken)}`
      const response = await fetch(url, { signal: AbortSignal.timeout(9000), cache: 'no-store' })
      const data = await response.json()
      if (data?.error) return null
      const row = Array.isArray(data?.data) ? data.data[0] : null
      // Sem linha = nada gasto hoje (a Meta só devolve insights de quem entregou).
      if (!row) return { spend: 0, revenue: 0, sales: 0 }
      const spend = parseFloat(row.spend || '0') || 0
      const sales = sumList(row.conversions, (v) => parseInt(v, 10)) || Math.round(purchaseValue(row.actions))
      const revenue = sumList(row.conversion_values, parseFloat) || purchaseValue(row.action_values)
      return { spend, revenue, sales }
    } catch (error) {
      console.error('[change-snapshots] falha ao consultar insights:', error)
      return null
    }
  }
  return run()
}

export interface PreviousValues {
  dailyBudget: number | null
  lifetimeBudget: number | null
  bidAmount: number | null
}

/**
 * Valores ATUAIS (antes da alteração) de orçamento e lance da campanha/conjunto, em unidades da
 * moeda da conta (a Meta devolve em centavos). Disparado junto com startMetricsCapture, ANTES do
 * POST de alteração; best-effort (null = não deu para ler). Alimenta o "de → para" da coluna
 * "Última atualização".
 */
export function startPreviousValuesCapture(
  entityId: string,
  accessToken: string,
  entityType: SnapshotEntity = 'adset'
): Promise<PreviousValues | null> {
  const run = async (): Promise<PreviousValues | null> => {
    try {
      const url =
        `https://graph.facebook.com/v23.0/${encodeURIComponent(entityId)}` +
        `?fields=${entityType === 'campaign' ? 'daily_budget,lifetime_budget' : 'daily_budget,lifetime_budget,bid_amount'}&access_token=${encodeURIComponent(accessToken)}`
      const response = await fetch(url, { signal: AbortSignal.timeout(9000), cache: 'no-store' })
      const data = await response.json()
      if (data?.error) {
        console.error('[change-snapshots] leitura do valor anterior falhou:', data.error.message)
        return null
      }
      const units = (v: unknown) => {
        const n = Number(v)
        return v !== undefined && v !== null && v !== '' && isFinite(n) && n > 0 ? n / 100 : null
      }
      return { dailyBudget: units(data.daily_budget), lifetimeBudget: units(data.lifetime_budget), bidAmount: units(data.bid_amount) }
    } catch {
      return null
    }
  }
  return run()
}

async function currencyOfAccount(accountId: string): Promise<string | null> {
  try {
    const raw = accountId.replace(/^act_/, '')
    const { data } = await getSupabaseAdmin()
      .from('meta_ad_accounts')
      .select('currency')
      .in('meta_account_id', [raw, `act_${raw}`])
      .limit(1)
    return data?.[0]?.currency ? String(data[0].currency).toUpperCase() : null
  } catch {
    return null
  }
}

export interface RecordArgs {
  userId: string
  accountId?: string | null
  entityType: SnapshotEntity
  entityId: string
  action: SnapshotAction
  detail?: Record<string, unknown>
  metrics: Promise<EntityMetrics | null>
  /** Valores de antes da alteração (orçamento/lance), para o "de → para". Opcional. */
  previous?: Promise<PreviousValues | null>
  /** Instante real da alteração (ISO). Só para mudanças vindas do histórico da Meta; padrão = agora. */
  createdAt?: string
}

/** Grava o registro da alteração (com os números do instante). Nunca lança erro. */
export async function recordChangeSnapshot(args: RecordArgs): Promise<void> {
  try {
    const m = await args.metrics
    const accountId = args.accountId || ''
    const currency = accountId ? await currencyOfAccount(accountId) : null
    const profit = m ? m.revenue - m.spend : null
    const roi = m && m.spend > 0 ? m.revenue / m.spend : null
    const admin = getSupabaseAdmin()
    // "De" do "de → para": só vale se for diferente do novo valor (senão a leitura pegou a mudança
    // já aplicada e não sabemos o valor antigo).
    let detail: Record<string, unknown> | null = args.detail ?? null
    const prev = args.previous ? await args.previous : null
    if (prev && detail) {
      const lifetime = detail.budgetType === 'lifetime'
      const before = args.action === 'budget' ? (lifetime ? prev.lifetimeBudget : prev.dailyBudget) : args.action === 'bid' ? prev.bidAmount : null
      const after = args.action === 'budget' ? detail.budget : args.action === 'bid' ? detail.bidAmount : null
      if (before !== null && typeof after === 'number' && Math.abs(before - after) > 0.004) detail = { ...detail, previous: before }
    }
    const { data: inserted, error } = await admin.from('change_snapshots').insert({
      user_id: args.userId,
      account_id: accountId,
      entity_type: args.entityType,
      entity_id: args.entityId,
      action: args.action,
      detail,
      currency,
      spend: m?.spend ?? null,
      revenue: m?.revenue ?? null,
      sales: m?.sales ?? null,
      profit,
      roi,
      ...(args.createdAt ? { created_at: args.createdAt } : {})
    }).select('id').single()
    if (error) {
      console.error('[change-snapshots] falha ao gravar:', error.message)
      return
    }
    // Um registro por campanha/conjunto: a alteração mais recente SOBRESCREVE a anterior. Só apaga
    // os antigos depois de o novo ter sido gravado, para nunca ficar sem registro.
    if (inserted?.id) {
      const { error: delError } = await admin
        .from('change_snapshots')
        .delete()
        .eq('user_id', args.userId)
        .eq('entity_type', args.entityType)
        .eq('entity_id', args.entityId)
        .neq('id', inserted.id)
      if (delError) console.error('[change-snapshots] falha ao limpar antigos:', delError.message)
    }
  } catch (error) {
    console.error('[change-snapshots] erro ao registrar:', error)
  }
}

export interface SnapshotRow {
  id: string
  entity_id: string
  action: SnapshotAction
  detail: Record<string, unknown> | null
  currency: string | null
  spend: number | null
  profit: number | null
  sales: number | null
  roi: number | null
  created_at: string
}

/** Registro mais recente por campanha/conjunto (`perEntity` = 1: cada alteração sobrescreve a anterior; registros antigos que sobraram são ignorados). */
export async function listSnapshots(
  userId: string,
  entityType: SnapshotEntity,
  ids: string[],
  perEntity = 1
): Promise<Record<string, SnapshotRow[]>> {
  const out: Record<string, SnapshotRow[]> = {}
  if (ids.length === 0) return out
  const { data, error } = await getSupabaseAdmin()
    .from('change_snapshots')
    .select('id, entity_id, action, detail, currency, spend, profit, sales, roi, created_at')
    .eq('user_id', userId)
    .eq('entity_type', entityType)
    .in('entity_id', ids)
    .in('action', ['budget', 'bid']) // ligar/pausar NÃO entra na coluna (e não pode esconder o registro do orçamento)
    .order('created_at', { ascending: false })
    .limit(Math.min(ids.length * Math.max(perEntity, 5), 2000)) // folga p/ duplicados antigos
  if (error) throw new Error(error.message)
  for (const row of (data || []) as any[]) {
    const list = (out[row.entity_id] ||= [])
    if (list.length >= perEntity) continue
    list.push({
      id: row.id,
      entity_id: row.entity_id,
      action: row.action,
      detail: row.detail,
      currency: row.currency,
      spend: row.spend === null ? null : Number(row.spend),
      profit: row.profit === null ? null : Number(row.profit),
      sales: row.sales,
      roi: row.roi === null ? null : Number(row.roi),
      created_at: row.created_at
    })
  }
  return out
}
