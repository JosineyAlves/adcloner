/**
 * H&W (Hotmart & Wealth) — POSTBACK configurado na própria plataforma (Integrações > Postback).
 *  - Venda: tipo Normal, evento "Pedido concluído" (event_type ORDER_COMPLETED, order_status PAID).
 *    order_payout vem em UNIDADES da moeda (diferente do webhook da H&W, que usa centavos).
 *  - Checkout iniciado: tipo Pixel; o gatilho chega com event_type = "PAGE_VIEW" (página de checkout).
 *  - UTMs como campos soltos (utm_campaign/medium/content no formato NOME|ID; utm_term = posicionamento).
 * É também o adaptador padrão: o que nenhuma outra plataforma reconhece é lido como H&W.
 */
import type { CheckoutEvent, ParsedSale, PlatformAdapter } from './types'
import { pick, safeRaw, splitNameId, payoutToCents, fullPayload, detectUpsell } from './common'

export function parseHwSale(payload: Record<string, string>): ParsedSale {
  const event = (pick(payload, ['event_type', 'event', 'type']) || '').toLowerCase()
  const status = (pick(payload, ['order_status', 'status']) || '').toLowerCase()

  // Venda = evento de compra/pedido concluído; ignora checkout/carrinho/pagamento em andamento.
  const looksLikeSale = !event || /purchase|paid|order|approved|complet|compra|venda|sale|upsell/.test(event)
  const notSale = /checkout|cart|carrinho|payment_info|pending|fail|refund|cancel|chargeback/.test(event)
  const statusOk = !status || /paid|approved|complet|conclu|aprovad|pago|success/.test(status)
  const isSale = looksLikeSale && !notSale && statusOk

  const payoutRaw = pick(payload, ['order_payout', 'order_payout_back', 'payout', 'commission', 'commission_value', 'affiliate_commission'])
  const testFlag = (pick(payload, ['is_test', 'istest', 'test']) || '').toLowerCase()

  const raw = safeRaw(payload)
  const isUpsell = detectUpsell(payload)
  if (isUpsell) raw['is_upsell'] = '1'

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
    rawFull: { ...fullPayload(payload), ...(isUpsell ? { is_upsell: '1' } : {}) },
  }
}

export function parseHwCheckout(payload: Record<string, string>): CheckoutEvent {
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

export const hwAdapter: PlatformAdapter = {
  id: 'hw',
  label: 'H&W',
  detect: () => true,
  parseSale: parseHwSale,
  parseCheckout: parseHwCheckout,
  ignoredLabel: () => 'ignorado: não é evento de venda',
}
