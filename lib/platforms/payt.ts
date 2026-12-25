import type { ParsedSale, PlatformAdapter } from './types'
import { NO_CHECKOUT } from './types'
import { pick, safeRaw, splitNameId, fullPayload } from './common'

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

  const raw = safeRaw(payload)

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

export const paytAdapter: PlatformAdapter = {
  id: 'payt',
  label: 'Payt',
  detect: (p) => !!p['integration_key'] && !!(p['transaction_id'] || p['cart_id']),
  parseSale: parsePaytSale,
  parseCheckout: () => NO_CHECKOUT,
  ignoredLabel: (p) => `ignorado (Payt): ${p['type'] || 'evento'}${p['status'] ? ` · ${p['status']}` : ''}`,
}
