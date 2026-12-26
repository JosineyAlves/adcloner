/**
 * Contrato dos adaptadores de plataforma de vendas.
 *
 * Cada plataforma (H&W, Cakto, Greenn, Payt...) envia avisos num formato próprio. O adaptador
 * RECONHECE o aviso e o TRADUZ para o formato comum abaixo. Quem grava no banco, notifica ou
 * mostra na tela só conhece o formato comum — nunca o da plataforma.
 *
 * Para suportar uma plataforma nova: criar lib/platforms/<nome>.ts com um PlatformAdapter,
 * registrá-lo em lib/platforms/index.ts e acrescentar um exemplo em scripts/platform-fixtures.
 */

export type SalesProvider = 'hw' | 'cakto' | 'greenn' | 'payt'

export interface ParsedSale {
  /** Plataforma de origem do evento. */
  provider: SalesProvider
  isSale: boolean
  orderNumber: string | null
  currency: string | null
  payoutRaw: string | null
  /** Comissão líquida do dono da conta, em centavos. */
  commissionCents: number | null
  productName: string | null
  campaign: { name: string | null; id: string | null }
  adset: { name: string | null; id: string | null }
  ad: { name: string | null; id: string | null }
  placement: string | null
  isTest: boolean
  /** Nº do pedido da venda principal quando esta venda é um order bump (a Greenn envia o bump como venda separada). */
  bumpOfOrder?: string | null
  /** Corpo sem dados pessoais (aparece no diagnóstico). */
  raw: Record<string, string>
  /** Corpo completo, só para o servidor (nunca devolver à interface). */
  rawFull: Record<string, string>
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

export const NO_CHECKOUT: CheckoutEvent = {
  isCheckout: false,
  offerTitle: null,
  dedupe: { field: 'hcid', value: null },
  kind: 'ic',
  step: null,
}

export interface PlatformAdapter {
  id: SalesProvider
  label: string
  /** O corpo (já achatado, chaves em minúsculas) é desta plataforma? */
  detect(payload: Record<string, string>): boolean
  /** Traduz o aviso para o formato comum de venda (isSale=false quando não for venda paga). */
  parseSale(payload: Record<string, string>): ParsedSale
  /** Traduz avisos de checkout (iniciado/abandonado); NO_CHECKOUT quando não houver. */
  parseCheckout(payload: Record<string, string>): CheckoutEvent
  /** Texto do resultado para avisos ignorados (aparece no diagnóstico). */
  ignoredLabel(payload: Record<string, string>): string
}
