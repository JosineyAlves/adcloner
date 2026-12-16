'use client'

import { useEffect, useRef, useState } from 'react'
import { Coins, Loader2, AlertTriangle } from 'lucide-react'
import { useCurrency } from '@/contexts/CurrencyContext'

// Seletor da moeda de exibição das métricas (US$ / R$). Só muda o que é MOSTRADO: orçamento e lance
// continuam na moeda da conta de anúncio. Ver contexts/CurrencyContext.tsx.
export default function CurrencySelector() {
  const {
    displayCurrency,
    setDisplayCurrency,
    rateMode,
    setRateMode,
    manualRate,
    setManualRate,
    adjustPct,
    setAdjustPct,
    activeCurrency,
    isConverting,
    ratesLoading,
    missingCurrencies,
    usdToBrl
  } = useCurrency()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  // Campos de texto locais (aceitam vírgula) — só viram número ao sair do campo.
  const [manualText, setManualText] = useState('')
  const [adjustText, setAdjustText] = useState('')

  useEffect(() => {
    setManualText(manualRate ? String(manualRate).replace('.', ',') : '')
  }, [manualRate])
  useEffect(() => {
    setAdjustText(adjustPct ? String(adjustPct).replace('.', ',') : '')
  }, [adjustPct])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const parse = (text: string) => {
    const n = parseFloat(text.replace(',', '.'))
    return isFinite(n) ? n : NaN
  }

  const label = activeCurrency === 'BRL' ? 'R$' : activeCurrency === 'USD' ? 'US$' : activeCurrency
  const warning = missingCurrencies.length > 0
  const brl = displayCurrency === 'BRL'

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="Moeda de exibição"
        aria-label="Moeda de exibição"
        className="flex items-center gap-1.5 px-3 py-1.5 text-sm text-gray-700 dark:text-gray-200 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-ds-md hover:bg-gray-50 dark:hover:bg-gray-700 focus:outline-none focus:ring-2 focus:ring-brand-500 transition-colors"
      >
        {ratesLoading ? (
          <Loader2 className="w-4 h-4 animate-spin text-gray-500" />
        ) : warning ? (
          <AlertTriangle className="w-4 h-4 text-amber-500" />
        ) : (
          <Coins className="w-4 h-4 text-gray-500 dark:text-gray-400" />
        )}
        <span className="font-medium">{label}</span>
        {isConverting && <span className="hidden sm:inline text-xs text-gray-500 dark:text-gray-400">convertido</span>}
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-2 w-72 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4 shadow-lg text-sm text-gray-700 dark:text-gray-200">
          <div className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-1.5">Exibir valores em</div>
          <div className="grid grid-cols-2 gap-1 rounded-md bg-gray-100 dark:bg-gray-700 p-1">
            {(['USD', 'BRL'] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setDisplayCurrency(c)}
                className={`rounded px-2 py-1 text-sm transition-colors ${
                  displayCurrency === c
                    ? 'bg-white dark:bg-gray-800 shadow-sm font-medium'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                }`}
              >
                {c === 'USD' ? 'Dólar (US$)' : 'Real (R$)'}
              </button>
            ))}
          </div>

          {brl && (
            <div className="mt-4 space-y-3">
              <div>
                <div className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-1.5">Cotação do dólar</div>
                <div className="grid grid-cols-2 gap-1 rounded-md bg-gray-100 dark:bg-gray-700 p-1">
                  {(['auto', 'manual'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setRateMode(m)}
                      className={`rounded px-2 py-1 text-sm transition-colors ${
                        rateMode === m
                          ? 'bg-white dark:bg-gray-800 shadow-sm font-medium'
                          : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                      }`}
                    >
                      {m === 'auto' ? 'Automática' : 'Manual'}
                    </button>
                  ))}
                </div>
                {rateMode === 'manual' && (
                  <div className="mt-2 flex items-center gap-2">
                    <span className="text-gray-500 dark:text-gray-400">US$ 1 =</span>
                    <input
                      inputMode="decimal"
                      value={manualText}
                      placeholder="5,40"
                      onChange={(e) => setManualText(e.target.value)}
                      onBlur={() => {
                        const n = parse(manualText)
                        setManualRate(n > 0 ? n : null)
                      }}
                      className="w-20 rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                    <span className="text-gray-500 dark:text-gray-400">R$</span>
                  </div>
                )}
                <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
                  {usdToBrl
                    ? usdToBrl.manual
                      ? `Usando a cotação manual de R$ ${usdToBrl.base.toFixed(4).replace('.', ',')}.`
                      : `Média do período: R$ ${usdToBrl.base.toFixed(4).replace('.', ',')}${usdToBrl.asOf ? ` (última cotação em ${usdToBrl.asOf.split('-').reverse().join('/')})` : ''}.`
                    : rateMode === 'manual'
                    ? 'Informe a cotação para converter.'
                    : ratesLoading
                    ? 'Buscando cotação...'
                    : 'Cotação indisponível agora.'}
                </p>
              </div>

              <div>
                <div className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-1.5">Ajuste (IOF/spread)</div>
                <div className="flex items-center gap-2">
                  <input
                    inputMode="decimal"
                    value={adjustText}
                    placeholder="0"
                    onChange={(e) => setAdjustText(e.target.value)}
                    onBlur={() => {
                      const n = parse(adjustText)
                      setAdjustPct(isFinite(n) ? n : 0)
                    }}
                    className="w-20 rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                  <span className="text-gray-500 dark:text-gray-400">% a mais sobre o valor convertido</span>
                </div>
                {usdToBrl && adjustPct !== 0 && (
                  <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
                    Cotação efetiva: R$ {usdToBrl.effective.toFixed(4).replace('.', ',')} por US$ 1.
                  </p>
                )}
              </div>
            </div>
          )}

          {warning && (
            <p className="mt-3 flex items-start gap-1.5 rounded-md bg-amber-50 dark:bg-amber-500/10 p-2 text-xs text-amber-700 dark:text-amber-400">
              <AlertTriangle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
              <span>
                Sem cotação para {missingCurrencies.join(', ')}. Os valores estão sendo mostrados na moeda original, sem conversão.
              </span>
            </p>
          )}

          <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
            A conversão é só visual. Orçamento e lance continuam na moeda da conta de anúncio, e nada muda no que é enviado à Meta.
          </p>
        </div>
      )}
    </div>
  )
}
