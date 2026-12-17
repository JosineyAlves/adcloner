/**
 * Conversão de moeda para o painel Meta Business.
 *
 * PROBLEMA: contas de anúncio da Meta podem estar em qualquer moeda (USD, EUR, etc. — campo
 * `currency`/`account_currency` da conta). A Graph API SEMPRE retorna spend/orçamento/CPC/CPM/
 * cost_per_* no valor NUMÉRICO BRUTO da moeda da própria conta — a Meta não faz nenhuma
 * conversão de câmbio para quem consome a API (confirmado na documentação oficial: a doc de
 * moedas só explica o "offset" de subdivisão de cada moeda — https://developers.facebook.com/
 * docs/marketing-api/currencies/ — e a referência de AdAccount só diz que `currency` reflete a
 * moeda configurada na conta — https://developers.facebook.com/docs/marketing-api/reference/
 * ad-account/ — nenhuma delas menciona conversão automática). O bug reportado pelo usuário era
 * exatamente isso: o vmetrics pegava o número bruto de uma conta em USD e formatava com
 * `Intl.NumberFormat('pt-BR', {currency: 'BRL'})`, ou seja, mostrava "US$ 10" como "R$ 10" sem
 * converter nada — 1 dólar virava "1 real" na tela.
 *
 * SOLUÇÃO: como trackers de terceiros fazem (ex.: UTMify, citado pelo usuário), convertemos os
 * campos monetários para BRL usando uma cotação de câmbio de verdade ANTES de devolver os dados
 * pro painel — assim a linha de totais (que soma campanhas de contas diferentes, possivelmente
 * em moedas diferentes) soma valores já na mesma moeda, e todo o resto do app (que sempre
 * formata em BRL) passa a mostrar o valor certo.
 *
 * Fonte da cotação: AwesomeAPI (https://docs.awesomeapi.com.br/api-de-moedas), gratuita, sem
 * chave de API, mantida por devs brasileiros — não é a cotação "oficial" da Meta (que não expõe
 * nenhuma API própria de câmbio pra terceiros), mas é uma cotação de mercado real, atualizada
 * continuamente, o mesmo tipo de fonte que ferramentas de tracking usam pra esse propósito.
 */

import { cache } from './cache'

// 12h de cache por par de moeda — a cotação de fechamento não muda o dia todo pra esse uso
// (dashboard de métricas, não uma corretora), e evita bater na API externa a cada requisição.
const EXCHANGE_RATE_CACHE_TTL_MS = 12 * 60 * 60 * 1000

/**
 * Retorna a cotação de conversão de `fromCurrency` para BRL (ex.: 5.42 para USD atualmente).
 * Se a moeda já for BRL, ou se a busca externa falhar por qualquer motivo, retorna 1 (sem
 * converter) — melhor mostrar o valor na moeda original do que quebrar a página ou usar uma
 * cotação inventada.
 */
export async function getExchangeRateToBRL(fromCurrency: string | null | undefined): Promise<number> {
  const currency = (fromCurrency || 'BRL').toUpperCase()
  if (currency === 'BRL') return 1

  const cacheKey = `fx-rate:${currency}-BRL`
  const cached = cache.get<number>(cacheKey)
  if (cached !== null && cached !== undefined) return cached

  try {
    const response = await fetch(`https://economia.awesomeapi.com.br/json/last/${currency}-BRL`, {
      // Timeout curto — isso roda no meio da busca de campanhas/anúncios; se a API de câmbio
      // estiver lenta ou fora do ar, não vale a pena travar o dashboard inteiro por causa dela.
      signal: AbortSignal.timeout(5000)
    })
    const data = await response.json()
    const pairKey = `${currency}BRL`
    const rate = parseFloat(data?.[pairKey]?.bid)

    if (!rate || isNaN(rate)) {
      console.warn(`⚠️ Cotação ${currency}->BRL não encontrada na resposta da AwesomeAPI, usando 1 (sem converter)`)
      return 1
    }

    cache.set(cacheKey, rate, EXCHANGE_RATE_CACHE_TTL_MS)
    return rate
  } catch (error) {
    console.error(`❌ Erro ao buscar cotação ${currency}->BRL, usando 1 (sem converter):`, error)
    return 1
  }
}

// Todos os campos monetários que aparecem em algum dos objetos de campanha/conjunto/anúncio/
// conta do painel (ver lib/types.ts) — impressões, cliques, CTR, frequência, contagens de
// conversão e rankings ficam de fora de propósito, por não serem valores em dinheiro.
export const MONETARY_FIELDS = [
  'spend',
  'cpm',
  'cpc',
  'cost_per_unique_click',
  'cost_per_unique_inline_link_click',
  'cost_per_conversion',
  'cost_per_initiate_checkout',
  'cost_per_action_type',
  'cost_per_inline_link_click',
  'cost_per_landing_page_view',
  'cost_per_ad_click',
  'cost_per_outbound_click',
  'cost_per_unique_outbound_click',
  'cost_per_thruplay',
  'cost_per_15_sec_video_view',
  'cost_per_2_sec_continuous_video_view',
  'conversion_values',
  'daily_budget',
  'lifetime_budget',
  'amount_spent',
  'balance',
  'spend_cap'
] as const

/**
 * Aplica a cotação em cima de um item (campanha/conjunto/anúncio/conta) já montado, multiplicando
 * só os campos numéricos presentes em `MONETARY_FIELDS` (campos que não existem no item, ou que
 * não são number, são ignorados sem erro). Guarda a moeda original em `original_currency` — não
 * usado na UI ainda, mas deixa registrado de onde veio o valor convertido, caso vire relevante
 * mostrar "convertido de USD" no futuro. Quando a cotação é 1 (BRL, ou falha na busca), não
 * recalcula nada — só marca a moeda original.
 */
export function applyCurrencyConversion<T extends Record<string, any>>(
  item: T,
  rate: number,
  originalCurrency: string
): T {
  if (rate === 1) {
    return { ...item, original_currency: originalCurrency }
  }

  const converted: Record<string, any> = { ...item, original_currency: originalCurrency }
  for (const field of MONETARY_FIELDS) {
    const value = (item as any)[field]
    if (typeof value === 'number') {
      converted[field] = value * rate
    }
  }
  return converted as T
}
