/**
 * Notificações de venda (recurso restrito, liberado só para e-mails em SALES_NOTIFY_EMAILS).
 *
 * Fluxo (resumo; cada plataforma tem seu adaptador em lib/platforms): a plataforma envia um POSTBACK de venda ("Pedido concluído") para /api/postbacks/hw/<token>;
 * a rota grava a venda (sem dados pessoais do comprador) e dispara um Web Push para os aparelhos
 * que ativaram a notificação na aba "Notificações" — no estilo da Hotmart:
 * título "Venda realizada", corpo "Sua comissão: US$ X,XX" (sem nº do pedido nem forma de pagamento).
 *
 * COMO REMOVER: ver sql/sales-notifications-remove.sql.
 *
 * ⚠️ Server-only (service_role key + chave privada VAPID).
 */

import { randomBytes } from 'crypto'
import { setVapidDetails, sendNotification } from 'web-push'
import { getSupabaseAdmin } from './supabase-admin'
import {
  detectProvider, parseSalePostback, parseCheckoutPostback, ignoredLabel, flattenPayload, splitNameId, payoutToCents,
  sanitizePayload, fullPayload,
} from './platforms'
import type { CheckoutEvent, ParsedSale, SalesProvider } from './platforms'

// Reexporta para quem já importa daqui; a leitura de cada plataforma vive em lib/platforms/*.
export { detectProvider, parseSalePostback, parseCheckoutPostback, ignoredLabel, flattenPayload, splitNameId, payoutToCents, sanitizePayload, fullPayload }
export type { CheckoutEvent, ParsedSale, SalesProvider }

export interface HwSale {
  id: string
  order_number: string
  received_at: string
  currency: string | null
  commission_cents: number | null
  payout_raw: string | null
  product_name: string | null
  campaign_id: string | null
  campaign_name: string | null
  adset_id: string | null
  adset_name: string | null
  ad_id: string | null
  ad_name: string | null
  placement: string | null
  is_test: boolean
}

export async function isSalesNotifyUser(userId: string): Promise<boolean> {
  const allowed = (process.env.SALES_NOTIFY_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
  if (allowed.length === 0) return false
  const { data } = await getSupabaseAdmin().auth.admin.getUserById(userId)
  const email = data?.user?.email?.toLowerCase()
  return !!email && allowed.includes(email)
}

// ---- Token da URL do postback -----------------------------------------------------------------

export async function getOrCreateToken(userId: string): Promise<string> {
  const db = getSupabaseAdmin()
  const { data } = await db.from('hw_integrations').select('token').eq('user_id', userId).maybeSingle()
  if (data?.token) return data.token
  const token = randomBytes(24).toString('hex')
  const { error } = await db.from('hw_integrations').insert({ user_id: userId, token })
  if (error) {
    // corrida: outra requisição criou primeiro
    const again = await db.from('hw_integrations').select('token').eq('user_id', userId).maybeSingle()
    if (again.data?.token) return again.data.token
    throw new Error(error.message)
  }
  return token
}

export async function rotateToken(userId: string): Promise<string> {
  const token = randomBytes(24).toString('hex')
  const { error } = await getSupabaseAdmin()
    .from('hw_integrations')
    .upsert({ user_id: userId, token, created_at: new Date().toISOString() })
  if (error) throw new Error(error.message)
  return token
}

export async function findUserByToken(token: string): Promise<string | null> {
  if (!/^[a-f0-9]{48}$/.test(token)) return null
  const { data } = await getSupabaseAdmin().from('hw_integrations').select('user_id').eq('token', token).maybeSingle()
  return data?.user_id ?? null
}

// ---- Leitura do postback ----------------------------------------------------------------------

const CURRENCY_SYMBOL: Record<string, string> = {
  USD: 'US$', BRL: 'R$', EUR: '€', GBP: '£', MXN: 'MX$', CAD: 'CA$', AUD: 'A$', ARS: 'AR$', CLP: 'CLP$', COP: 'COL$', PEN: 'S/',
}

export function formatMoney(cents: number | null, currency: string | null): string {
  const cur = (currency || 'USD').toUpperCase()
  const symbol = CURRENCY_SYMBOL[cur] || cur
  if (cents === null) return `${symbol} —`
  const value = (cents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return `${symbol} ${value}`
}

export interface PostbackLogEntry {
  id: string
  received_at: string
  method: string | null
  content_type: string | null
  user_agent: string | null
  event_type: string | null
  order_number: string | null
  outcome: string
  payload: Record<string, string> | null
}

/** Registra uma chamada recebida no postback. Nunca derruba o fluxo principal. */
export async function logPostback(
  userId: string,
  entry: {
    method: string
    contentType: string | null
    userAgent: string | null
    payload: Record<string, string>
    outcome: string
    orderNumber?: string | null
  }
) {
  try {
    const event = entry.payload['event_type'] || entry.payload['event'] || entry.payload['type'] || null
    await getSupabaseAdmin().from('hw_postback_log').insert({
      user_id: userId,
      method: entry.method,
      content_type: entry.contentType?.slice(0, 120) ?? null,
      user_agent: entry.userAgent?.slice(0, 200) ?? null,
      event_type: event?.slice(0, 120) ?? null,
      order_number: entry.orderNumber ?? entry.payload['order_number'] ?? null,
      outcome: entry.outcome.slice(0, 200),
      payload: sanitizePayload(entry.payload),
      payload_full: fullPayload(entry.payload),
      provider: detectProvider(entry.payload),
    })
  } catch (err) {
    console.error('[sales-notifications] falha ao registrar postback:', err)
  }
}

export async function listPostbackLog(userId: string, limit = 10): Promise<PostbackLogEntry[]> {
  const { data, error } = await getSupabaseAdmin()
    .from('hw_postback_log')
    .select('id, received_at, method, content_type, user_agent, event_type, order_number, outcome, payload')
    .eq('user_id', userId)
    .order('received_at', { ascending: false })
    .limit(limit)
  if (error) return []
  return (data ?? []) as PostbackLogEntry[]
}

/** Já notificamos este checkout (mesma sessão/lead) nos últimos 30 min? (recarregar a página ou novas etapas repetem o evento) */
export async function checkoutRecentlyNotified(userId: string, dedupe: CheckoutEvent['dedupe']): Promise<boolean> {
  if (!dedupe.value) return false
  const since = new Date(Date.now() - 30 * 60 * 1000).toISOString()
  const { count } = await getSupabaseAdmin()
    .from('hw_postback_log')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq(`payload->>${dedupe.field}`, dedupe.value)
    .like('outcome', '%notificado%')
    .gte('received_at', since)
  return (count ?? 0) > 0
}

export function checkoutMessage(offerTitle: string | null, tag: string, kind: 'ic' | 'abandoned' = 'ic', step: string | null = null): PushMessage {
  if (kind === 'abandoned') {
    return {
      title: 'Checkout abandonado',
      body: offerTitle ? `Oferta: ${offerTitle}${step ? ` · etapa ${step}` : ''}` : 'Alguém abandonou o checkout',
      tag,
      url: '/notificacoes',
    }
  }
  return {
    title: 'Checkout iniciado (IC)',
    body: offerTitle ? `Oferta: ${offerTitle}` : 'Alguém iniciou o checkout',
    tag,
    url: '/notificacoes',
  }
}

// ---- Gravação + push --------------------------------------------------------------------------

/** Grava a venda. Retorna false se já existia (reenvio do postback) — aí não notifica de novo. */
export async function saveSale(userId: string, sale: ParsedSale, orderNumber: string): Promise<boolean> {
  const { error } = await getSupabaseAdmin().from('hw_sales').insert({
    user_id: userId,
    order_number: orderNumber,
    currency: sale.currency,
    commission_cents: sale.commissionCents,
    payout_raw: sale.payoutRaw,
    product_name: sale.productName,
    campaign_id: sale.campaign.id,
    campaign_name: sale.campaign.name,
    adset_id: sale.adset.id,
    adset_name: sale.adset.name,
    ad_id: sale.ad.id,
    ad_name: sale.ad.name,
    placement: sale.placement,
    is_test: sale.isTest,
    raw: sale.raw,
    raw_full: sale.rawFull,
    provider: sale.provider,
  })
  if (error) {
    if (error.code === '23505') return false
    throw new Error(error.message)
  }
  return true
}

export async function listSales(userId: string, limit = 10): Promise<HwSale[]> {
  const { data, error } = await getSupabaseAdmin()
    .from('hw_sales')
    .select('id, order_number, received_at, currency, commission_cents, payout_raw, product_name, campaign_id, campaign_name, adset_id, adset_name, ad_id, ad_name, placement, is_test')
    .eq('user_id', userId)
    .order('received_at', { ascending: false })
    .limit(limit)
  if (error) return []
  return (data ?? []) as HwSale[]
}

// web-push 4.x é ESM puro (só exports nomeados, sem default) — por isso import nomeado.
function configurePush(): boolean {
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  const priv = process.env.VAPID_PRIVATE_KEY
  if (!pub || !priv) return false
  setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:contato@vmetrics.app', pub, priv)
  return true
}

export async function countSubscriptions(userId: string): Promise<number> {
  const { count } = await getSupabaseAdmin()
    .from('push_subscriptions')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
  return count ?? 0
}

export async function saveSubscription(
  userId: string,
  sub: { endpoint: string; keys: { p256dh: string; auth: string } },
  userAgent: string | null
) {
  const { error } = await getSupabaseAdmin()
    .from('push_subscriptions')
    .upsert(
      { user_id: userId, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, user_agent: userAgent?.slice(0, 300) ?? null },
      { onConflict: 'endpoint' }
    )
  if (error) throw new Error(error.message)
}

export async function removeSubscription(userId: string, endpoint: string) {
  await getSupabaseAdmin().from('push_subscriptions').delete().eq('user_id', userId).eq('endpoint', endpoint)
}

export interface PushMessage {
  title: string
  body: string
  tag?: string
  url?: string
}

/** Envia o push a todos os aparelhos do usuário; remove assinaturas expiradas (404/410). */
export async function sendPushToUser(userId: string, message: PushMessage): Promise<{ sent: number; failed: number }> {
  if (!configurePush()) return { sent: 0, failed: 0 }
  const db = getSupabaseAdmin()
  const { data: subs } = await db.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('user_id', userId)
  let sent = 0
  let failed = 0
  await Promise.all(
    (subs ?? []).map(async (s) => {
      try {
        await sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify(message),
          { TTL: 60 * 60 * 24, urgency: 'high' }
        )
        sent++
        await db.from('push_subscriptions').update({ last_success_at: new Date().toISOString() }).eq('id', s.id)
      } catch (err: any) {
        failed++
        if (err?.statusCode === 404 || err?.statusCode === 410) {
          await db.from('push_subscriptions').delete().eq('id', s.id)
        } else {
          console.error('[sales-notifications] push falhou:', err?.statusCode, err?.body || err?.message)
        }
      }
    })
  )
  return { sent, failed }
}

export function saleMessage(sale: Pick<ParsedSale, 'commissionCents' | 'currency' | 'isTest'>, tag: string): PushMessage {
  return {
    title: sale.isTest ? 'Venda realizada (teste)' : 'Venda realizada',
    body: `Sua comissão: ${formatMoney(sale.commissionCents, sale.currency)}`,
    tag,
    url: '/notificacoes',
  }
}
