/**
 * Funções comuns aos adaptadores de plataforma: achatar o corpo, escolher campos, separar "NOME|ID",
 * converter valores e filtrar dados pessoais.
 */

// Chaves que podem trazer dados pessoais — nunca vão para o banco (nem no "raw" de diagnóstico).
export const PII_KEY = /customer|buyer|email|phone|fone|address|endereco|document|cpf|cnpj|^ip|_ip$|user_agent|latitude|longitude|affiliate|zip|cep|secret|holder|card_last|qrcode|barcode|commissions_\d+_user|paymenturl|boleturl|^client_|^sale_client|^lead_(name|email|phone|cpf|doc)|^seller_name|^commission_\d+_(email|name)/i

/** Nunca gravar, nem no corpo completo: credenciais e dados de meio de pagamento / documento. */
export const NEVER_STORE_KEY = /secret|holder|card_last|cardnumber|qrcode|barcode|docnumber|doctype|cpf|cnpj|paymenturl|boleturl/i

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

export function pick(p: Record<string, string>, keys: string[]): string | null {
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

/** Corpo sem chaves que possam ter dado pessoal, com limite de tamanho (para o registro bruto). */
export function sanitizePayload(payload: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  let n = 0
  for (const [k, v] of Object.entries(payload)) {
    if (PII_KEY.test(k)) continue
    if (n++ >= 200) break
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


/** Cópia do corpo sem chaves com dados pessoais e com valores curtos (campo "raw" de diagnóstico). */
export function safeRaw(payload: Record<string, string>): Record<string, string> {
  const raw: Record<string, string> = {}
  for (const [k, v] of Object.entries(payload)) {
    if (!PII_KEY.test(k)) raw[k] = v.slice(0, 300)
  }
  return raw
}

/**
 * Upsell: true quando o evento/tipo se chama "upsell" ou quando algum campo com "upsell" no nome vem
 * preenchido com valor verdadeiro (ex.: products_0_isUpsell = true na H&W). Campo "false"/"0"/vazio não conta.
 * Hoje só a H&W informa upsell; na Greenn nenhum campo de upsell foi visto (jan/2027), então a checagem
 * genérica fica pronta para quando aparecer um.
 */
export function detectUpsell(payload: Record<string, string>): boolean {
  for (const [k, v] of Object.entries(payload)) {
    const val = String(v ?? '').trim().toLowerCase()
    if (/^(event|event_type|type|order_type|sale_type)$/i.test(k) && /upsell/.test(val)) return true
    if (/upsell/i.test(k) && val !== '' && val !== '0' && val !== 'false' && val !== 'null') return true
  }
  return false
}
