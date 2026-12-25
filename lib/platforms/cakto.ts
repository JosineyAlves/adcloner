/**
 * Cakto — webhooks { event: "purchase_approved", secret, data: {...} } (campos "data_*" após achatar).
 * Eventos vistos: purchase_approved, purchase_refused, pix_gerado, checkout_abandonment.
 * Só purchase_approved com status paid é venda. Comissão do dono da conta: data_commissions_N_totalamount.
 */
import type { ParsedSale, PlatformAdapter } from './types'
import { NO_CHECKOUT } from './types'
import { pick, safeRaw, splitNameId, payoutToCents, fullPayload } from './common'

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

  const raw = safeRaw(payload)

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

export const caktoAdapter: PlatformAdapter = {
  id: 'cakto',
  label: 'Cakto',
  detect: (p) => !!p['event'] && Object.keys(p).some((k) => k.startsWith('data_')),
  parseSale: parseCaktoSale,
  // Na Cakto não há "checkout iniciado" (só abandono/PIX gerado): não vira notificação de IC.
  parseCheckout: () => NO_CHECKOUT,
  ignoredLabel: (p) => `ignorado (Cakto): ${p['event'] || 'evento sem nome'}`,
}
