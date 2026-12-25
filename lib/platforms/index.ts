/**
 * Registro das plataformas. A ordem importa: as específicas vêm primeiro e a H&W (padrão) por último.
 * Para suportar uma plataforma nova: criar o adaptador e acrescentá-lo em ADAPTERS.
 */
import type { CheckoutEvent, ParsedSale, PlatformAdapter, SalesProvider } from './types'
import { caktoAdapter } from './cakto'
import { greennAdapter } from './greenn'
import { paytAdapter } from './payt'
import { hwAdapter } from './hw'

export type { CheckoutEvent, ParsedSale, PlatformAdapter, SalesProvider } from './types'
export { flattenPayload, splitNameId, payoutToCents, sanitizePayload, fullPayload } from './common'

const ADAPTERS: PlatformAdapter[] = [caktoAdapter, greennAdapter, paytAdapter]

export function getAdapter(payload: Record<string, string>): PlatformAdapter {
  return ADAPTERS.find((a) => a.detect(payload)) ?? hwAdapter
}

export function detectProvider(payload: Record<string, string>): SalesProvider {
  return getAdapter(payload).id
}

export function parseSalePostback(payload: Record<string, string>): ParsedSale {
  return getAdapter(payload).parseSale(payload)
}

export function parseCheckoutPostback(payload: Record<string, string>): CheckoutEvent {
  return getAdapter(payload).parseCheckout(payload)
}

/** Texto do resultado para avisos que não são venda (aparece no diagnóstico). */
export function ignoredLabel(payload: Record<string, string>): string {
  return getAdapter(payload).ignoredLabel(payload)
}
