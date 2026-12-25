/**
 * Notificações de venda (recurso restrito, liberado só para e-mails em SALES_NOTIFY_EMAILS).
 *
 * Fluxo: a H&W envia um POSTBACK de venda ("Pedido concluído") para /api/postbacks/hw/<token>;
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

// Chaves que podem trazer dados pessoais — nunca vão para o banco (nem no "raw" de diagnóstico).
const PII_KEY = /customer|buyer|email|phone|fone|address|endereco|document|cpf|cnpj|^ip|_ip$|user_agent|latitude|longitude|affiliate|zip|cep|secret|holder|card_last|qrcode|barcode|commissions_\d+_user|paymenturl|boleturl/i

/** Nunca gravar, nem no corpo completo: credenciais e dados de meio de pagamento / documento. */
const NEVER_STORE_KEY = /secret|holder|card_last|cardnumber|qrcode|barcode|docnumber|doctype|cpf|cnpj|paymenturl|boleturl/i

/** Achata o corpo (JSON aninhado/querystring) em { chave_minuscula: texto }. */
export function flattenPayload(input: unknown, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  if (input === null || input === undefined) return out
  if (typeof input === 'object' && !Array.isArray(input)) {
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      flattenPayload(v, prefix ? `${prefix}_${k}` : k, out)
    }
  } else if (Array.isArray(input)) {
    input.forEach((v, i) => flattenPayload(v, prefix ? `${prefix}_${i}` : String(i), out))
  } else if (prefix) {
    out[prefix.toLowerCase()] = String(input)
  }
  return out
}

function pick(p: Record<string, string>, keys: string[]): string | null {
  for (const k of keys) {
    const v = p[k]
    if (v !== undefined && v.trim() !== '') return v.trim()
  }
  return null
}

/** "NOME|ID" -> { name, id } (separa pelo ÚLTIMO "|"; ignora macros não resolvidas {{...}}). */
export function splitNameId(value: string | null): { name: string | null; id: string | null } {
  if (!value) return { name: null, id: null }
  let v = value
  try {
    v = decodeURIComponent(value.replace(/\+/g, ' '))
  } catch {
    // mantém como veio
  }
  if (v.includes('{{')) return { name: null, id: null }
  const i = v.lastIndexOf('|')
  if (i === -1) return /^\d{8,}$/.test(v.trim()) ? { name: null, id: v.trim() } : { name: v.trim() || null, id: null }
  const id = v.slice(i + 1).trim()
  const name = v.slice(0, i).trim() || null
  return { name, id: /^\d+$/.test(id) ? id : null }
}

/**
 * Converte o valor de comissão do postback (order_payout) em CENTAVOS.
 * CONFIRMADO com a primeira venda real (24/11/2026): no postback o valor vem em UNIDADES da moeda
 * (order_payout = "100" para uma comissão de US$ 100,00) — diferente do webhook da H&W, que usa
 * centavos. Aceita "100", "100.50" e "100,50". O valor cru fica salvo em payout_raw.
 */
export function payoutToCents(raw: string | null): number | null {
  if (!raw) return null
  const s = raw.replace(/[^\d.,-]/g, '')
  if (!s) return null
  // "1.234,56" (pt-BR) -> vírgula é o decimal; "1,234.56" (en) -> ponto é o decimal.
  let normalized = s
  if (s.includes(',') && s.includes('.')) {
    normalized = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '')
  } else if (s.includes(',')) {
    normalized = s.replace(',', '.')
  }
  const n = parseFloat(normalized)
  return Number.isFinite(n) ? Math.round(n * 100) : null
}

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

/** Corpo sem chaves que possam ter dado pessoal, com limite de tamanho (para o registro bruto). */
export function sanitizePayload(payload: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  let n = 0
  for (const [k, v] of Object.entries(payload)) {
    if (PII_KEY.test(k)) continue
    if (n++ >= 100) break
    out[k] = v.slice(0, 500)
  }
  return out
}

/**
 * Corpo COMPLETO do postback, inclusive dados pessoais (nome, e-mail, telefone, IP, user agent...).
 * Fica só em colunas *_full, lidas apenas pelo servidor (RLS sem policies). NUNCA devolver estas
 * colunas à interface. Objetivo: histórico bruto para a futura Conversions API / S2S.
 */
export function fullPayload(payload: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  let n = 0
  for (const [k, v] of Object.entries(payload)) {
    if (NEVER_STORE_KEY.test(k)) continue
    if (n++ >= 300) break
    out[k.slice(0, 120)] = String(v).slice(0, 2000)
  }
  return out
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

export interface ParsedSale {
  /** Plataforma de origem do evento ('hw', 'cakto'...). */
  provider: string
  isSale: boolean
  orderNumber: string | null
  currency: string | null
  payoutRaw: string | null
  commissionCents: number | null
  productName: string | null
  campaign: { name: string | null; id: string | null }
  adset: { name: string | null; id: string | null }
  ad: { name: string | null; id: string | null }
  placement: string | null
  isTest: boolean
  raw: Record<string, string>
  rawFull: Record<string, string>
}

/**
 * Evento de checkout iniciado (IC) do postback tipo Pixel. Não é venda.
 * Observado em 22/11/2026: o gatilho "Checkout iniciado" da H&W chega com event_type = "PAGE_VIEW"
 * (visualização da página de checkout), não com "checkout" no nome — por isso PAGE_VIEW também conta.
 */
// ---- Plataformas ------------------------------------------------------------------------------
// Cada plataforma envia um formato diferente. Aqui o evento recebido é reconhecido e traduzido para
// o formato comum (ParsedSale), com a moeda e a comissão certas. Para suportar uma plataforma nova:
// acrescentar um detector em detectProvider e um parser como parseCaktoSale.

export type SalesProvider = 'hw' | 'cakto' | 'greenn' | 'payt'

export function detectProvider(payload: Record<string, string>): SalesProvider {
  // Cakto: { event: "purchase_approved", secret, data: {...} } -> campos "data_*" após achatar.
  if (payload['event'] && Object.keys(payload).some((k) => k.startsWith('data_'))) return 'cakto'
  // Greenn: { type: "sale"|"lead"|"contract", event: "saleUpdated"|"checkoutAbandoned"|..., seller_id, offer_hash... }
  const ev = (payload['event'] || '').toLowerCase()
  if (/^(saleupdated|checkoutabandoned|contractupdated|complaint)/.test(ev) || payload['sale_id'] || payload['lead_id']) return 'greenn'
  // Payt: { type: "order", transaction_id, integration_key, ... } (sem "event").
  if (payload['integration_key'] && (payload['transaction_id'] || payload['cart_id'])) return 'payt'
  return 'hw'
}

/** Eventos da Cakto que representam venda aprovada (os demais ficam só no registro). */
const CAKTO_SALE_EVENTS = /^purchase_approved$/

function caktoCommission(payload: Record<string, string>): string | null {
  const idx = new Set<number>()
  for (const k of Object.keys(payload)) {
    const m = /^data_commissions_(\d+)_/.exec(k)
    if (m) idx.add(parseInt(m[1], 10))
  }
  const list = Array.from(idx).sort((a, b) => a - b)
  if (list.length === 0) return null
  const mine = (process.env.SALES_NOTIFY_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)
  // A comissão do dono da conta: o item cujo usuário é o e-mail liberado; senão o produtor; senão o primeiro.
  const chosen =
    list.find((i) => mine.includes((payload[`data_commissions_${i}_user`] || '').toLowerCase())) ??
    list.find((i) => (payload[`data_commissions_${i}_type`] || '').toLowerCase() === 'producer') ??
    list[0]
  return pick(payload, [`data_commissions_${chosen}_totalamount`])
}

export function parseCaktoSale(payload: Record<string, string>): ParsedSale {
  const event = (payload['event'] || '').toLowerCase()
  const status = (payload['data_status'] || '').toLowerCase()
  const isSale = CAKTO_SALE_EVENTS.test(event) && (!status || status === 'paid')

  const payoutRaw = caktoCommission(payload)
  const email = (payload['data_customer_email'] || '').toLowerCase()
  const commissionUser = (payload['data_commissions_0_user'] || '').toLowerCase()
  // Evento de teste da própria Cakto (cliente de exemplo).
  const isTest = /@example\.(com|org)$/.test(email) || commissionUser === 'teste@teste.com'

  const raw: Record<string, string> = {}
  for (const [k, v] of Object.entries(payload)) {
    if (!PII_KEY.test(k)) raw[k] = v.slice(0, 300)
  }

  return {
    provider: 'cakto',
    isSale,
    // refid é o código curto do pedido na Cakto; data_id é o UUID do pedido.
    orderNumber: pick(payload, ['data_refid', 'data_id']),
    currency: pick(payload, ['data_currency', 'data_offer_currency']),
    payoutRaw,
    commissionCents: payoutToCents(payoutRaw),
    productName: pick(payload, ['data_product_name', 'data_offer_name']),
    campaign: splitNameId(pick(payload, ['data_utm_campaign'])),
    adset: splitNameId(pick(payload, ['data_utm_medium'])),
    ad: splitNameId(pick(payload, ['data_utm_content'])),
    placement: pick(payload, ['data_utm_term']),
    isTest,
    raw,
    rawFull: fullPayload(payload),
  }
}

// ---- Greenn -----------------------------------------------------------------------------------
// Observado (18–25/12/2026, 74 vendas): um POST JSON por mudança de status da venda.
//  - type "sale", event "saleUpdated"; status em `currentstatus` (= `sale_status`) e `oldstatus`
//    (paid | refused | refunded | chargedback | waiting_payment...). Só "paid" conta como venda.
//  - `sale_id` identifica a venda (um reenvio/atualização repete o mesmo id); usa-se como nº do pedido.
//  - Valores em UNIDADES da moeda (`sale_amount` "14.9" = R$ 14,90), `currency` BRL.
//    `sale_fee` = taxa da Greenn; `sale_seller_balance` = o que o vendedor recebe (amount − fee) = comissão.
//  - UTMs não vêm como campos: vêm como pares `salemetas_N_meta_key` / `salemetas_N_meta_value`
//    (utm_source, utm_medium, utm_campaign, utm_content, src, fbp, ch_id...). utm_term nunca apareceu.
//  - type "lead", event "checkoutAbandoned": checkout abandonado (lead_id, lead_step, offer_name). Não é
//    "checkout iniciado": só dispara depois que o comprador preencheu dados e saiu.

/** Pares salemetas_N_meta_key/meta_value -> { chave: valor }. */
function greennMetas(payload: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, key] of Object.entries(payload)) {
    const m = /^salemetas_(\d+)_meta_key$/.exec(k)
    if (!m) continue
    const v = payload[`salemetas_${m[1]}_meta_value`]
    if (key && v !== undefined && v.trim() !== '') out[key.toLowerCase()] = v.trim()
  }
  return out
}

export function parseGreennSale(payload: Record<string, string>): ParsedSale {
  const event = (payload['event'] || '').toLowerCase()
  const status = (payload['currentstatus'] || payload['sale_status'] || '').toLowerCase()
  const isSale = (payload['type'] || 'sale').toLowerCase() === 'sale' && /^saleupdated$/.test(event || 'saleupdated') && status === 'paid'

  const amount = parseFloat(payload['sale_amount'] || payload['sale_total'] || '')
  const fee = parseFloat(payload['sale_fee'] || '')
  const balance = pick(payload, ['sale_seller_balance'])
  const payoutRaw = balance ?? (Number.isFinite(amount) && Number.isFinite(fee) ? (amount - fee).toFixed(2) : null)

  const metas = greennMetas(payload)
  const raw: Record<string, string> = {}
  for (const [k, v] of Object.entries(payload)) {
    if (!PII_KEY.test(k)) raw[k] = v.slice(0, 300)
  }
  for (const [k, v] of Object.entries(metas)) raw[`meta_${k}`] = v.slice(0, 300)

  return {
    provider: 'greenn',
    isSale,
    orderNumber: pick(payload, ['sale_id']),
    currency: pick(payload, ['currency']),
    payoutRaw,
    commissionCents: payoutToCents(payoutRaw),
    productName: pick(payload, ['offer_name', 'product_name', 'oferta']),
    campaign: splitNameId(metas['utm_campaign'] ?? null),
    adset: splitNameId(metas['utm_medium'] ?? null),
    ad: splitNameId(metas['utm_content'] ?? null),
    placement: metas['utm_term'] ?? null,
    isTest: false,
    raw,
    rawFull: fullPayload(payload),
  }
}

// ---- Payt -------------------------------------------------------------------------------------
// Observado (só o evento de teste da Payt, 22/12/2026): POST JSON sem "event"; { type: "order",
// status: "paid", transaction_id, cart_id, test: "true", integration_key, commission: [{type, amount,
// email}], link: { query_params/sources: { utm_* } } ...}.
//  - Valores em CENTAVOS (product_price "133299" = R$ 1.332,99; commission_N_amount idem).
//  - Comissões por papel (platform | producer | affiliation): usa a do e-mail liberado, senão a do produtor.
//  - Moeda não vem no corpo: a Payt é brasileira, assume BRL (a confirmar com uma venda real).
export function parsePaytSale(payload: Record<string, string>): ParsedSale {
  const status = (payload['status'] || payload['transaction_payment_status'] || '').toLowerCase()
  const isSale = (payload['type'] || 'order').toLowerCase() === 'order' && status === 'paid'

  const idx = new Set<number>()
  for (const k of Object.keys(payload)) {
    const m = /^commission_(\d+)_amount$/.exec(k)
    if (m) idx.add(parseInt(m[1], 10))
  }
  const list = Array.from(idx).sort((a, b) => a - b)
  const mine = (process.env.SALES_NOTIFY_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)
  const chosen =
    list.find((i) => mine.includes((payload[`commission_${i}_email`] || '').toLowerCase())) ??
    list.find((i) => (payload[`commission_${i}_type`] || '').toLowerCase() === 'producer') ??
    list[0]
  const cents = chosen !== undefined ? parseInt(payload[`commission_${chosen}_amount`] || '', 10) : NaN
  const commissionCents = Number.isFinite(cents) ? cents : null

  const utm = (name: string) =>
    pick(payload, [`link_query_params_${name}`, `link_sources_${name}`, `origin_query_params_${name}`, `origin_sources_${name}`])

  const raw: Record<string, string> = {}
  for (const [k, v] of Object.entries(payload)) {
    if (!PII_KEY.test(k)) raw[k] = v.slice(0, 300)
  }

  return {
    provider: 'payt',
    isSale,
    orderNumber: pick(payload, ['transaction_id', 'cart_id']),
    currency: 'BRL',
    payoutRaw: commissionCents !== null ? (commissionCents / 100).toFixed(2) : null,
    commissionCents,
    productName: pick(payload, ['product_name']),
    campaign: splitNameId(utm('utm_campaign')),
    adset: splitNameId(utm('utm_medium')),
    ad: splitNameId(utm('utm_content')),
    placement: utm('utm_term'),
    isTest: (payload['test'] || '').toLowerCase() === 'true',
    raw,
    rawFull: fullPayload(payload),
  }
}

/** Texto do resultado para eventos que não são venda, por plataforma (aparece no diagnóstico). */
export function ignoredLabel(payload: Record<string, string>): string {
  switch (detectProvider(payload)) {
    case 'cakto':
      return `ignorado (Cakto): ${payload['event'] || 'evento sem nome'}`
    case 'greenn': {
      const st = payload['currentstatus'] || payload['sale_status']
      return `ignorado (Greenn): ${payload['event'] || 'evento sem nome'}${st ? ` · ${st}` : ''}`
    }
    case 'payt':
      return `ignorado (Payt): ${payload['type'] || 'evento'}${payload['status'] ? ` · ${payload['status']}` : ''}`
    default:
      return 'ignorado: não é evento de venda'
  }
}

export interface CheckoutEvent {
  isCheckout: boolean
  offerTitle: string | null
  /** Chave de sessão para não notificar o mesmo checkout de novo (hcid na H&W, lead_id na Greenn). */
  dedupe: { field: 'hcid' | 'lead_id'; value: string | null }
  /** 'ic' = checkout iniciado (H&W); 'abandoned' = checkout abandonado (Greenn). */
  kind: 'ic' | 'abandoned'
  step: string | null
}

export function parseCheckoutPostback(payload: Record<string, string>): CheckoutEvent {
  const provider = detectProvider(payload)
  const none: CheckoutEvent = { isCheckout: false, offerTitle: null, dedupe: { field: 'hcid', value: null }, kind: 'ic', step: null }
  // Cakto e Payt: não há "checkout iniciado" (Cakto só abandono/PIX gerado): não vira notificação de IC.
  if (provider === 'cakto' || provider === 'payt') return none
  if (provider === 'greenn') {
    if (!/^checkoutabandoned$/i.test(payload['event'] || '')) return none
    return {
      isCheckout: true,
      offerTitle: pick(payload, ['offer_name', 'product_name', 'oferta']),
      dedupe: { field: 'lead_id', value: pick(payload, ['lead_id']) },
      kind: 'abandoned',
      step: pick(payload, ['lead_step']),
    }
  }
  const event = (pick(payload, ['event_type', 'event', 'type']) || '').toLowerCase()
  const isCheckout =
    (/checkout|page_?view|initiate/.test(event)) && !/payment|pagamento|complet|paid|purchase|cart/.test(event)
  return {
    isCheckout,
    offerTitle: pick(payload, ['offer_title', 'buy_link_title', 'product_name']),
    dedupe: { field: 'hcid', value: pick(payload, ['hcid']) },
    kind: 'ic',
    step: null,
  }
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

export function parseSalePostback(payload: Record<string, string>): ParsedSale {
  const provider = detectProvider(payload)
  if (provider === 'cakto') return parseCaktoSale(payload)
  if (provider === 'greenn') return parseGreennSale(payload)
  if (provider === 'payt') return parsePaytSale(payload)
  const event = (pick(payload, ['event_type', 'event', 'type']) || '').toLowerCase()
  const status = (pick(payload, ['order_status', 'status']) || '').toLowerCase()

  // Venda = evento de compra/pedido concluído; ignora checkout/carrinho/pagamento em andamento.
  const looksLikeSale = !event || /purchase|paid|order|approved|complet|compra|venda|sale|upsell/.test(event)
  const notSale = /checkout|cart|carrinho|payment_info|pending|fail|refund|cancel|chargeback/.test(event)
  const statusOk = !status || /paid|approved|complet|conclu|aprovad|pago|success/.test(status)
  const isSale = looksLikeSale && !notSale && statusOk

  const payoutRaw = pick(payload, ['order_payout', 'order_payout_back', 'payout', 'commission', 'commission_value', 'affiliate_commission'])
  const testFlag = (pick(payload, ['is_test', 'istest', 'test']) || '').toLowerCase()

  const raw: Record<string, string> = {}
  for (const [k, v] of Object.entries(payload)) {
    if (!PII_KEY.test(k)) raw[k] = v.slice(0, 300)
  }

  return {
    provider: 'hw',
    isSale,
    orderNumber: pick(payload, ['order_number', 'ordernumber', 'order_id', 'order']),
    currency: pick(payload, ['order_currency', 'currency']),
    payoutRaw,
    commissionCents: payoutToCents(payoutRaw),
    productName: pick(payload, ['product_name', 'product_title', 'product', 'product_0_name']),
    campaign: splitNameId(pick(payload, ['utm_campaign'])),
    adset: splitNameId(pick(payload, ['utm_medium'])),
    ad: splitNameId(pick(payload, ['utm_content'])),
    placement: pick(payload, ['utm_term']),
    isTest: testFlag === 'true' || testFlag === '1',
    raw,
    rawFull: fullPayload(payload),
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
