/**
 * Cotações de câmbio (moeda -> BRL) para a EXIBIÇÃO das métricas em reais.
 *
 * Importante: isto só serve para MOSTRAR valores convertidos na tela. Nada do que é enviado
 * para a Meta (orçamento, lance) passa por aqui — esses valores continuam sempre na moeda
 * nativa da conta de anúncio.
 *
 * Fonte: Frankfurter (cotações de referência do BCE, gratuito, sem chave). Guardamos a cotação de cada dia em `fx_rates` para
 * que um período (ex.: últimos 7 dias) use a MÉDIA das cotações do período, e não só a de hoje —
 * assim o gasto de dias antigos não é "reprecificado" pela cotação de hoje.
 *
 * Regra de ouro: NUNCA devolver "1" em silêncio quando não há cotação. Se não houver cotação,
 * a moeda simplesmente não vem no resultado e a tela mostra o valor na moeda nativa.
 */

import { getSupabaseAdmin } from './supabase-admin'

export interface FxRateInfo {
  /** Média das cotações do período pedido (X -> BRL). */
  average: number
  /** Cotação mais recente disponível. */
  latest: number
  /** Data (AAAA-MM-DD) da cotação mais recente. */
  asOf: string
  /** Quantos dias de cotação entraram na média. */
  days: number
}

const BRAZIL_TZ = 'America/Sao_Paulo'
const MAX_RANGE_DAYS = 400
const TODAY_REFRESH_MS = 3 * 60 * 60 * 1000

function dateInBrazil(ts: number): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: BRAZIL_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date(ts))
}

function addDays(date: string, delta: number): string {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + delta)
  return d.toISOString().slice(0, 10)
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const CURRENCY_RE = /^[A-Z]{3}$/

interface StoredRate {
  rate_date: string
  rate: number
  created_at: string
}

/**
 * Busca no Frankfurter (cotações de referência do Banco Central Europeu, gratuito, sem chave) as
 * cotações diárias entre duas datas e grava em fx_rates. Só há cotação em dias úteis — fins de
 * semana e feriados ficam sem linha (a média do período usa só os dias que existem).
 * https://frankfurter.dev
 */
async function fetchAndStore(currency: string, from: string, to: string): Promise<void> {
  const url = `https://api.frankfurter.dev/v1/${from}..${to}?base=${currency}&symbols=BRL`
  const response = await fetch(url, { signal: AbortSignal.timeout(8000), cache: 'no-store' })
  if (!response.ok) throw new Error(`Frankfurter respondeu ${response.status}`)
  const data = await response.json()
  const byDay = data?.rates
  if (!byDay || typeof byDay !== 'object') throw new Error('Resposta inesperada do Frankfurter')

  const nowIso = new Date().toISOString()
  const rows: { pair: string; rate_date: string; rate: number; created_at: string }[] = []
  for (const [rate_date, value] of Object.entries(byDay as Record<string, { BRL?: number }>)) {
    const rate = Number(value?.BRL)
    if (!rate || !isFinite(rate)) continue
    rows.push({ pair: `${currency}-BRL`, rate_date, rate, created_at: nowIso })
  }
  if (rows.length === 0) throw new Error('Frankfurter não devolveu cotações para o período')

  const { error } = await getSupabaseAdmin().from('fx_rates').upsert(rows, { onConflict: 'pair,rate_date' })
  if (error) throw new Error(`Falha ao gravar fx_rates: ${error.message}`)
}

async function readStored(currency: string, from: string, to: string): Promise<StoredRate[]> {
  const { data, error } = await getSupabaseAdmin()
    .from('fx_rates')
    .select('rate_date, rate, created_at')
    .eq('pair', `${currency}-BRL`)
    .gte('rate_date', from)
    .lte('rate_date', to)
    .order('rate_date', { ascending: true })
  if (error) throw new Error(error.message)
  return (data || []).map((r: any) => ({ rate_date: r.rate_date, rate: Number(r.rate), created_at: r.created_at }))
}

async function ratesForCurrency(currency: string, since: string, until: string): Promise<FxRateInfo | null> {
  const today = dateInBrazil(Date.now())
  const effectiveUntil = until > today ? today : until
  // Folga de 7 dias antes do início: fins de semana/feriados não têm cotação e o primeiro dia do
  // período pega a última cotação disponível antes dele.
  const from = addDays(since, -7)

  let stored: StoredRate[] = []
  try {
    stored = await readStored(currency, from, effectiveUntil)
  } catch (error) {
    console.error('[fx] erro lendo fx_rates:', error)
  }

  const last = stored[stored.length - 1]
  const first = stored[0]
  const includesToday = effectiveUntil >= today
  // Só reconsulta a fonte de tempos em tempos (a cotação do dia sai no começo da tarde; fins de
  // semana/feriados não têm cotação nova) em vez de a cada requisição.
  const staleToday = includesToday && (!last || Date.now() - new Date(last.created_at).getTime() > TODAY_REFRESH_MS)
  const missingStart = !first || first.rate_date > addDays(since, -4)
  const missingEnd = !last || last.rate_date < addDays(effectiveUntil, -4)

  if (staleToday || missingStart || missingEnd) {
    try {
      await fetchAndStore(currency, from, effectiveUntil)
      stored = await readStored(currency, from, effectiveUntil)
    } catch (error) {
      console.error(`[fx] falha ao atualizar ${currency}-BRL:`, error)
      // Sem rede/API: tenta ao menos a última cotação guardada de qualquer data.
      if (stored.length === 0) {
        try {
          const { data } = await getSupabaseAdmin()
            .from('fx_rates')
            .select('rate_date, rate, created_at')
            .eq('pair', `${currency}-BRL`)
            .order('rate_date', { ascending: false })
            .limit(1)
          if (data && data[0]) {
            stored = [{ rate_date: data[0].rate_date, rate: Number(data[0].rate), created_at: data[0].created_at }]
          }
        } catch {
          // segue sem cotação
        }
      }
    }
  }

  if (stored.length === 0) return null

  // Média só dos dias dentro do período; se nenhum dia caiu dentro (ex.: período só de fim de
  // semana), usa a última cotação disponível.
  const inRange = stored.filter((r) => r.rate_date >= since && r.rate_date <= effectiveUntil)
  const base = inRange.length > 0 ? inRange : [stored[stored.length - 1]]
  const average = base.reduce((sum, r) => sum + r.rate, 0) / base.length
  const latestRow = stored[stored.length - 1]
  return { average, latest: latestRow.rate, asOf: latestRow.rate_date, days: base.length }
}

/**
 * Cotações X -> BRL para cada moeda pedida, com média do período [since, until].
 * Moedas sem cotação disponível ficam de fora do resultado (nunca vira "1").
 */
export async function getFxRates(
  currencies: string[],
  since?: string | null,
  until?: string | null
): Promise<Record<string, FxRateInfo>> {
  const today = dateInBrazil(Date.now())
  let s = since && DATE_RE.test(since) ? since : today
  let u = until && DATE_RE.test(until) ? until : today
  if (u < s) [s, u] = [u, s]
  if (s < addDays(u, -MAX_RANGE_DAYS)) s = addDays(u, -MAX_RANGE_DAYS)

  const result: Record<string, FxRateInfo> = {}
  const unique = Array.from(new Set(currencies.map((c) => c.toUpperCase()))).filter(
    (c) => CURRENCY_RE.test(c) && c !== 'BRL'
  )
  await Promise.all(
    unique.map(async (currency) => {
      const info = await ratesForCurrency(currency, s, u)
      if (info) result[currency] = info
    })
  )
  return result
}
