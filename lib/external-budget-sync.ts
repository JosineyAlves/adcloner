/**
 * Mudanças de ORÇAMENTO feitas fora do vmetrics (Gerenciador de Anúncios da Meta, outra ferramenta,
 * regra automática) entram na coluna "Última atualização" igual às feitas aqui.
 *
 * Fonte: histórico de alterações da conta (`/act_<id>/activities`, eventos update_campaign_budget e
 * update_ad_set_budget, com o valor antigo e o novo). Para cada campanha/conjunto pega a mudança
 * MAIS RECENTE e, se ela for mais nova que o registro que já existe, grava um registro com o
 * "de → para" e o horário EXATOS da Meta (`detail.external`), SEM gasto/vendas/lucro: esses números
 * do momento só existem de forma exata nas mudanças feitas pelo vmetrics (decisão do usuário:
 * não gravar dados aproximados).
 * Mudanças feitas pelo vmetrics já têm registro: são ignoradas (registro até 2 min depois do evento).
 * Tudo best-effort; sem agendador: roda quando o usuário abre/atualiza a tela de campanhas.
 * ⚠️ Server-only.
 */

import { getRateLimitBlock, setRateLimitBlock, isRateLimitErrorBody } from './meta-rate-limit'
import { SnapshotEntity, listSnapshots, recordChangeSnapshot } from './change-snapshots'

const GRAPH = 'https://graph.facebook.com/v23.0'
const WINDOW_DAYS = 7 // a Meta devolve 1 semana por padrão
const MAX_PAGES = 3
const MAX_EVENTS = 20 // por conta, por checagem
const OWN_CHANGE_TOLERANCE_MS = 120_000

const EVENT_ENTITY: Record<string, SnapshotEntity> = {
  update_campaign_budget: 'campaign',
  update_ad_set_budget: 'adset',
}

export interface ExternalBudgetEvent {
  entityType: SnapshotEntity
  entityId: string
  name: string | null
  eventTime: string // ISO
  oldBudget: number | null // unidades da moeda da conta
  newBudget: number | null
  budgetType: 'daily' | 'lifetime'
  actor: string | null
  app: string | null
}

export interface SyncResult {
  accountId: string
  recorded: number
  skipped?: string
  /** Só em dryRun. */
  events?: unknown[]
}

// extra_data vem como JSON em texto; o formato do valor varia (número, texto ou objeto) — lê de forma
// defensiva e devolve em unidades (a Meta usa centavos).
function numberFrom(v: unknown): number | null {
  if (typeof v === 'number') return isFinite(v) ? v : null
  if (typeof v === 'string' && v.trim() !== '' && isFinite(Number(v))) return Number(v)
  if (v && typeof v === 'object') {
    for (const inner of Object.values(v as Record<string, unknown>)) {
      const n = numberFrom(inner)
      if (n !== null) return n
    }
  }
  return null
}

export function parseBudgetEvent(raw: any): ExternalBudgetEvent | null {
  const entityType = EVENT_ENTITY[String(raw?.event_type || '')]
  if (!entityType || !raw?.object_id || !raw?.event_time) return null
  let extra: any = {}
  try {
    extra = typeof raw.extra_data === 'string' ? JSON.parse(raw.extra_data) : raw.extra_data || {}
  } catch {
    extra = {}
  }
  const units = (v: unknown) => {
    const n = numberFrom(v)
    return n === null ? null : n / 100
  }
  const text = JSON.stringify(extra).toLowerCase()
  const eventMs = typeof raw.event_time === 'number' ? raw.event_time * 1000 : Date.parse(String(raw.event_time))
  if (!isFinite(eventMs)) return null
  return {
    entityType,
    entityId: String(raw.object_id),
    name: raw.object_name ?? null,
    eventTime: new Date(eventMs).toISOString(),
    oldBudget: units(extra.old_value),
    newBudget: units(extra.new_value),
    budgetType: text.includes('lifetime') ? 'lifetime' : 'daily',
    actor: raw.actor_name ?? null,
    app: raw.application_name ?? null,
  }
}

async function graphGet(url: string): Promise<any> {
  const res = await fetch(url, { signal: AbortSignal.timeout(12000), cache: 'no-store' })
  return res.json()
}

async function fetchActivities(accountRaw: string, accessToken: string): Promise<{ rows: any[]; rateLimited: boolean; error?: string }> {
  const rows: any[] = []
  const since = Math.floor(Date.now() / 1000) - WINDOW_DAYS * 86400
  let url: string | undefined =
    `${GRAPH}/act_${accountRaw}/activities?fields=event_type,event_time,object_id,object_name,object_type,extra_data,application_name,actor_name` +
    `&since=${since}&limit=200&access_token=${encodeURIComponent(accessToken)}`
  for (let page = 0; url && page < MAX_PAGES; page++) {
    const data = await graphGet(url)
    if (data?.error) {
      if (isRateLimitErrorBody(data)) return { rows, rateLimited: true }
      return { rows, rateLimited: false, error: data.error.message || 'erro na Meta' }
    }
    rows.push(...(data?.data || []))
    url = data?.paging?.next
  }
  return { rows, rateLimited: false }
}

export async function syncExternalBudgetChanges(args: {
  userId: string
  accountId: string
  accessToken: string
  dryRun?: boolean
}): Promise<SyncResult> {
  const accountRaw = args.accountId.replace(/^act_/, '')
  const result: SyncResult = { accountId: `act_${accountRaw}`, recorded: 0 }
  if (getRateLimitBlock(result.accountId) || getRateLimitBlock(accountRaw)) return { ...result, skipped: 'rate_limited' }

  const activities = await fetchActivities(accountRaw, args.accessToken)
  if (activities.rateLimited) {
    setRateLimitBlock(result.accountId, null, 'Rate limit da Meta (histórico de alterações)')
    return { ...result, skipped: 'rate_limited' }
  }
  if (activities.error) return { ...result, skipped: activities.error }

  // Mudança mais recente de orçamento por campanha/conjunto.
  const latest = new Map<string, ExternalBudgetEvent>()
  for (const raw of activities.rows) {
    const ev = parseBudgetEvent(raw)
    if (!ev || ev.newBudget === null) continue
    const key = `${ev.entityType}:${ev.entityId}`
    const cur = latest.get(key)
    if (!cur || ev.eventTime > cur.eventTime) latest.set(key, ev)
  }
  const events = Array.from(latest.values()).sort((a, b) => (a.eventTime < b.eventTime ? 1 : -1)).slice(0, MAX_EVENTS)
  if (events.length === 0) return { ...result, events: args.dryRun ? [] : undefined }

  // Já tem registro igual ou mais novo (inclusive as mudanças feitas pelo próprio vmetrics)? Ignora.
  const existing: Record<string, number> = {}
  for (const type of ['campaign', 'adset'] as SnapshotEntity[]) {
    const ids = events.filter((e) => e.entityType === type).map((e) => e.entityId)
    if (ids.length === 0) continue
    const snaps = await listSnapshots(args.userId, type, ids)
    for (const [id, list] of Object.entries(snaps)) if (list[0]) existing[`${type}:${id}`] = Date.parse(list[0].created_at)
  }
  const fresh = events.filter((e) => {
    const have = existing[`${e.entityType}:${e.entityId}`]
    return !have || have < Date.parse(e.eventTime) - OWN_CHANGE_TOLERANCE_MS
  })
  if (args.dryRun) return { ...result, events: events.map((e) => ({ ...e, willRecord: fresh.includes(e), existingSnapshotAt: existing[`${e.entityType}:${e.entityId}`] ? new Date(existing[`${e.entityType}:${e.entityId}`]).toISOString() : null })) }
  if (fresh.length === 0) return result

  for (const ev of fresh) {
    await recordChangeSnapshot({
      userId: args.userId,
      accountId: result.accountId,
      entityType: ev.entityType,
      entityId: ev.entityId,
      action: 'budget',
      detail: {
        budget: ev.newBudget,
        budgetType: ev.budgetType,
        ...(ev.oldBudget !== null && ev.oldBudget !== ev.newBudget ? { previous: ev.oldBudget } : {}),
        external: true,
        ...(ev.app ? { app: ev.app } : {}),
      },
      metrics: Promise.resolve(null),
      createdAt: ev.eventTime,
    })
    result.recorded += 1
  }
  return result
}
