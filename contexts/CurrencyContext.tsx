'use client'

import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '@/contexts/AppContext'
import {
  DisplayCurrency,
  convertItemMoney,
  formatCountValue,
  formatMoneyValue,
  normalizeAccountId,
  presetToRange
} from '@/lib/display-currency'

/**
 * Moeda de exibição das métricas (USD ou BRL) — só afeta o que é MOSTRADO.
 *
 *  - Os dados e o estado das telas continuam na moeda nativa de cada conta de anúncio; a
 *    conversão acontece na hora de renderizar (convertItem), item a item, ANTES de somar totais.
 *  - Orçamento e lance editados pelo usuário seguem na moeda nativa (é o que a Meta aceita).
 *  - Cotação automática = média diária do período (Frankfurter/BCE via /api/fx); opcionalmente uma
 *    cotação manual de US$ e um "ajuste %" extra (IOF/spread) aplicado só em estrangeira -> BRL.
 *  - Sem cotação disponível: nada é convertido e os valores aparecem na moeda original, com o
 *    símbolo correto (nunca "R$" sobre um valor em dólar).
 */

type RateMode = 'auto' | 'manual'

interface FxRateInfo {
  average: number
  latest: number
  asOf: string
  days: number
}

interface CurrencySettings {
  displayCurrency: DisplayCurrency
  rateMode: RateMode
  manualRate: number | null
  adjustPct: number
}

// No servidor não existe layout effect (geraria aviso): lá usa o useEffect normal.
const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

const STORAGE_KEY = 'vmetrics:currency-settings:v1'
const DEFAULT_SETTINGS: CurrencySettings = { displayCurrency: 'USD', rateMode: 'auto', manualRate: null, adjustPct: 0 }

function normalizeSettings(p: any): CurrencySettings {
  return {
    displayCurrency: p?.displayCurrency === 'BRL' ? 'BRL' : 'USD',
    rateMode: p?.rateMode === 'manual' ? 'manual' : 'auto',
    manualRate: typeof p?.manualRate === 'number' && p.manualRate > 0 ? p.manualRate : null,
    adjustPct: typeof p?.adjustPct === 'number' && isFinite(p.adjustPct) ? p.adjustPct : 0
  }
}

function sameSettings(a: CurrencySettings, b: CurrencySettings) {
  return a.displayCurrency === b.displayCurrency && a.rateMode === b.rateMode && a.manualRate === b.manualRate && a.adjustPct === b.adjustPct
}

function loadSettings(): CurrencySettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_SETTINGS
    const p = JSON.parse(raw)
    return {
      displayCurrency: p.displayCurrency === 'BRL' ? 'BRL' : 'USD',
      rateMode: p.rateMode === 'manual' ? 'manual' : 'auto',
      manualRate: typeof p.manualRate === 'number' && p.manualRate > 0 ? p.manualRate : null,
      adjustPct: typeof p.adjustPct === 'number' && isFinite(p.adjustPct) ? p.adjustPct : 0
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

interface CurrencyContextType extends CurrencySettings {
  setDisplayCurrency: (c: DisplayCurrency) => void
  setRateMode: (m: RateMode) => void
  setManualRate: (r: number | null) => void
  setAdjustPct: (p: number) => void
  /** Informa o período exibido na tela (usado para a média da cotação). */
  setPeriod: (since: string, until: string) => void
  /** Moeda em que os valores estão sendo mostrados agora. */
  activeCurrency: string
  /** true quando algum valor está sendo realmente convertido (moeda da conta != exibida). */
  isConverting: boolean
  ratesLoading: boolean
  /** Moedas das contas para as quais não há cotação (exibidas na moeda original). */
  missingCurrencies: string[]
  /** Cotação US$ -> R$ efetivamente usada (já com o ajuste %), para mostrar na UI. */
  usdToBrl: { base: number; effective: number; asOf: string | null; manual: boolean } | null
  /** Moeda nativa de uma conta (por account_id, com ou sem "act_"). */
  currencyOfAccount: (accountId: string | null | undefined) => string
  convertMoney: (value: number, nativeCurrency: string) => number
  /** Converte os campos monetários do item (moeda = a da conta dele, ou `nativeCurrency` se informada). */
  convertItem: <T extends Record<string, any>>(item: T, nativeCurrency?: string) => T
  formatMoney: (value: number, currency?: string) => string
  formatCount: (value: number) => string
}

const CurrencyContext = createContext<CurrencyContextType | undefined>(undefined)

export function CurrencyProvider({ children }: { children: React.ReactNode }) {
  const { accounts } = useApp()
  const [settings, setSettings] = useState<CurrencySettings>(DEFAULT_SETTINGS)
  const [hydrated, setHydrated] = useState(false)
  const [period, setPeriodState] = useState<{ since: string; until: string } | null>(null)
  const [rates, setRates] = useState<Record<string, FxRateInfo>>({})
  const [ratesLoading, setRatesLoading] = useState(false)

  // Lê do localStorage só no cliente, depois da hidratação (evita divergência servidor/cliente).
  // useLayoutEffect (e não useEffect): roda ANTES do navegador pintar a tela, então a moeda salva (ex.: BRL)
  // já vale no primeiro quadro — com useEffect os valores apareciam um instante em USD (padrão) e só depois
  // "pulavam" para BRL. No servidor não há layout effect, então cai no useEffect para não gerar aviso.
  useIsoLayoutEffect(() => {
    const loaded = loadSettings()
    settingsRef.current = loaded
    setSettings(loaded)
    setHydrated(true)
  }, [])

  // Sincronização com a conta (Supabase, via /api/user-settings/currency): a escolha acompanha o usuário
  // em qualquer navegador. O localStorage continua sendo a cópia rápida (lida antes da primeira pintura).
  const settingsRef = useRef<CurrencySettings>(DEFAULT_SETTINGS)
  const userChangedRef = useRef(false)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const pushToServer = useCallback((s: CurrencySettings) => {
    fetch('/api/user-settings/currency', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ settings: s })
    }).catch(() => {
      // offline/sem sessão: fica só no navegador
    })
  }, [])

  const update = useCallback((patch: Partial<CurrencySettings>) => {
    userChangedRef.current = true
    setSettings((prev) => {
      const next = { ...prev, ...patch }
      settingsRef.current = next
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      } catch {
        // sem localStorage: a escolha vale só para esta sessão
      }
      // Debounce: a cotação manual/ajuste são digitados, não precisa gravar a cada tecla.
      if (saveTimer.current) clearTimeout(saveTimer.current)
      saveTimer.current = setTimeout(() => pushToServer(next), 600)
      return next
    })
  }, [pushToServer])

  // Ao abrir: busca a configuração salva na conta. Se existir, ela vale (ex.: navegador novo); se a conta
  // ainda não tem nada mas este navegador tem uma escolha, envia a do navegador (migração única).
  useEffect(() => {
    if (!hydrated) return
    let cancelled = false
    fetch('/api/user-settings/currency', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data) return
        if (userChangedRef.current) return // o usuário já mexeu nesta sessão: vale o que ele escolheu
        const local = settingsRef.current
        if (data.settings) {
          const remote = normalizeSettings(data.settings)
          if (!sameSettings(remote, local)) {
            settingsRef.current = remote
            setSettings(remote)
            try {
              window.localStorage.setItem(STORAGE_KEY, JSON.stringify(remote))
            } catch {}
          }
        } else if (!sameSettings(local, DEFAULT_SETTINGS)) {
          pushToServer(local)
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [hydrated, pushToServer])

  const setDisplayCurrency = useCallback((c: DisplayCurrency) => update({ displayCurrency: c }), [update])
  const setRateMode = useCallback((m: RateMode) => update({ rateMode: m }), [update])
  const setManualRate = useCallback((r: number | null) => update({ manualRate: r && r > 0 ? r : null }), [update])
  const setAdjustPct = useCallback(
    (p: number) => update({ adjustPct: isFinite(p) ? Math.max(-50, Math.min(100, p)) : 0 }),
    [update]
  )
  const setPeriod = useCallback((since: string, until: string) => {
    setPeriodState((prev) => (prev && prev.since === since && prev.until === until ? prev : { since, until }))
  }, [])

  const { displayCurrency, rateMode, manualRate, adjustPct } = settings
  const manualUsd = rateMode === 'manual' && manualRate ? manualRate : null

  // Moeda de cada conta (account_id sem "act_" -> moeda). Sem moeda informada = USD.
  const accountCurrency = useMemo(() => {
    const map = new Map<string, string>()
    for (const acc of accounts) map.set(normalizeAccountId(acc.id), (acc.currency || 'USD').toUpperCase())
    return map
  }, [accounts])

  const accountCurrencies = useMemo(() => Array.from(new Set(accountCurrency.values())), [accountCurrency])

  // Moedas cuja cotação precisamos buscar: as que diferem da exibida (+ a exibida, se não for BRL).
  const currenciesToFetch = useMemo(() => {
    const needed = new Set<string>()
    for (const c of accountCurrencies) {
      if (c !== displayCurrency) {
        needed.add(c)
        needed.add(displayCurrency)
      }
    }
    needed.delete('BRL')
    if (manualUsd) needed.delete('USD')
    return Array.from(needed).sort()
  }, [accountCurrencies, displayCurrency, manualUsd])

  const fetchKey = period && currenciesToFetch.length > 0 ? `${currenciesToFetch.join(',')}|${period.since}|${period.until}` : ''
  const lastFetchKey = useRef('')
  useEffect(() => {
    if (!hydrated || !fetchKey || !period) return
    if (lastFetchKey.current === fetchKey) return
    lastFetchKey.current = fetchKey
    let cancelled = false
    setRatesLoading(true)
    fetch(`/api/fx?currencies=${currenciesToFetch.join(',')}&since=${period.since}&until=${period.until}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return
        if (data?.success && data.rates) setRates(data.rates)
        else lastFetchKey.current = '' // tenta de novo na próxima mudança
      })
      .catch(() => {
        if (!cancelled) lastFetchKey.current = ''
      })
      .finally(() => {
        if (!cancelled) setRatesLoading(false)
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchKey, hydrated])

  // X -> BRL (sem ajuste). BRL = 1; US$ manual tem prioridade; sem cotação = null (nunca 1 "no escuro").
  const rateToBrl = useCallback(
    (c: string): number | null => {
      if (c === 'BRL') return 1
      if (c === 'USD' && manualUsd) return manualUsd
      return rates[c]?.average ?? null
    },
    [rates, manualUsd]
  )

  // Fator para converter 1 unidade de `from` na moeda exibida. null = sem cotação.
  const factorFor = useCallback(
    (from: string): number | null => {
      const f = from.toUpperCase()
      if (f === displayCurrency) return 1
      const rf = rateToBrl(f)
      const rt = rateToBrl(displayCurrency)
      if (rf === null || rt === null) return null
      let factor = rf / rt
      // Ajuste % (IOF/spread): só quando o destino é BRL e a origem é estrangeira.
      if (displayCurrency === 'BRL') factor *= 1 + adjustPct / 100
      return factor
    },
    [displayCurrency, rateToBrl, adjustPct]
  )

  const missingCurrencies = useMemo(
    () => accountCurrencies.filter((c) => factorFor(c) === null),
    [accountCurrencies, factorFor]
  )
  const conversionReady = missingCurrencies.length === 0

  // Quando faltar cotação para alguma conta, NADA é convertido (evita somar moedas diferentes
  // como se fossem a mesma) e os valores aparecem na moeda original dominante.
  const dominantNative = useMemo(() => {
    const counts = new Map<string, number>()
    Array.from(accountCurrency.values()).forEach((c) => counts.set(c, (counts.get(c) || 0) + 1))
    let best = 'USD'
    let bestCount = 0
    counts.forEach((n, c) => {
      if (n > bestCount) {
        best = c
        bestCount = n
      }
    })
    return best
  }, [accountCurrency])

  const activeCurrency = conversionReady ? displayCurrency : dominantNative
  const isConverting = conversionReady && accountCurrencies.some((c) => c !== displayCurrency)

  const currencyOfAccount = useCallback(
    (accountId: string | null | undefined) => accountCurrency.get(normalizeAccountId(accountId)) || 'USD',
    [accountCurrency]
  )

  const convertMoney = useCallback(
    (value: number, nativeCurrency: string) => {
      if (!conversionReady) return value
      const factor = factorFor(nativeCurrency.toUpperCase())
      return factor === null ? value : value * factor
    },
    [conversionReady, factorFor]
  )

  const convertItem = useCallback(
    <T extends Record<string, any>>(item: T, nativeCurrency?: string): T => {
      const native = nativeCurrency ? nativeCurrency.toUpperCase() : currencyOfAccount(item.account_id)
      const factor = conversionReady ? factorFor(native) ?? 1 : 1
      return convertItemMoney(item, factor, native)
    },
    [currencyOfAccount, conversionReady, factorFor]
  )

  const formatMoney = useCallback(
    (value: number, currency?: string) => formatMoneyValue(value, currency || activeCurrency),
    [activeCurrency]
  )
  const formatCount = useCallback((value: number) => formatCountValue(value, activeCurrency), [activeCurrency])

  const usdToBrl = useMemo(() => {
    const base = rateToBrl('USD')
    if (base === null) return null
    return {
      base,
      effective: base * (1 + adjustPct / 100),
      asOf: manualUsd ? null : rates.USD?.asOf ?? null,
      manual: !!manualUsd
    }
  }, [rateToBrl, adjustPct, manualUsd, rates])

  const value: CurrencyContextType = {
    ...settings,
    setDisplayCurrency,
    setRateMode,
    setManualRate,
    setAdjustPct,
    setPeriod,
    activeCurrency,
    isConverting,
    ratesLoading,
    missingCurrencies,
    usdToBrl,
    currencyOfAccount,
    convertMoney,
    convertItem,
    formatMoney,
    formatCount
  }

  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>
}

export function useCurrency() {
  const ctx = useContext(CurrencyContext)
  if (!ctx) throw new Error('useCurrency must be used within a CurrencyProvider')
  return ctx
}

/** Declara o período da tela (preset da Meta ou intervalo personalizado) para a média da cotação. */
export function useCurrencyPeriod(datePreset: string, customRange?: { since: string; until: string }) {
  const { setPeriod } = useCurrency()
  const since = customRange?.since
  const until = customRange?.until
  useEffect(() => {
    const range = presetToRange(datePreset, since && until ? { since, until } : undefined)
    setPeriod(range.since, range.until)
  }, [datePreset, since, until, setPeriod])
}
