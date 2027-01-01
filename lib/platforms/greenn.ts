import type { CheckoutEvent, ParsedSale, PlatformAdapter } from './types'
import { NO_CHECKOUT } from './types'
import { pick, safeRaw, splitNameId, payoutToCents, fullPayload, detectUpsell } from './common'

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
  const raw = safeRaw(payload)
  for (const [k, v] of Object.entries(metas)) raw[`meta_${k}`] = v.slice(0, 300)

  // Order bump: a Greenn manda o bump como uma venda SEPARADA (1–2 s depois da principal) com
  // `sale_bump_id` = nº da venda principal. Guardado em raw/raw_full como `bump_of_order` para o
  // futuro tracker contar o pedido (principal + bump) como uma compra só.
  const bumpOfOrder = pick(payload, ['sale_bump_id'])
  if (bumpOfOrder) raw['bump_of_order'] = bumpOfOrder
  // Upsell: marcado em raw/raw_full como is_upsell=1 (lido por lib/sales-attribution.ts).
  const isUpsell = detectUpsell(payload)
  if (isUpsell) raw['is_upsell'] = '1'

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
    bumpOfOrder,
    raw,
    rawFull: { ...fullPayload(payload), ...(bumpOfOrder ? { bump_of_order: bumpOfOrder } : {}), ...(isUpsell ? { is_upsell: '1' } : {}) },
  }
}

function parseGreennCheckout(payload: Record<string, string>): CheckoutEvent {
  if (!/^checkoutabandoned$/i.test(payload['event'] || '')) return NO_CHECKOUT
  return {
    isCheckout: true,
    offerTitle: pick(payload, ['offer_name', 'product_name', 'oferta']),
    dedupe: { field: 'lead_id', value: pick(payload, ['lead_id']) },
    kind: 'abandoned',
    step: pick(payload, ['lead_step']),
  }
}

export const greennAdapter: PlatformAdapter = {
  id: 'greenn',
  label: 'Greenn',
  detect: (p) => {
    const ev = (p['event'] || '').toLowerCase()
    return /^(saleupdated|checkoutabandoned|contractupdated|complaint)/.test(ev) || !!p['sale_id'] || !!p['lead_id']
  },
  parseSale: parseGreennSale,
  parseCheckout: parseGreennCheckout,
  ignoredLabel: (p) => {
    const st = p['currentstatus'] || p['sale_status']
    return `ignorado (Greenn): ${p['event'] || 'evento sem nome'}${st ? ` · ${st}` : ''}`
  },
}
