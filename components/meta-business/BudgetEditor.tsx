'use client'

import { useState, useRef, useEffect, useLayoutEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { X, Loader2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { formatMoneyValue } from '@/lib/display-currency'
import type { ChangeSnapshot } from './LastUpdatesCell'

interface BudgetEditorProps {
  id: string
  currentBudget: number // Já vem no valor bruto retornado pela Meta (sem conversão — ver seção 25)
  budgetType: 'daily' | 'lifetime'
  onUpdate: (id: string, budget: number, budgetType: 'daily' | 'lifetime') => Promise<void>
  disabled?: boolean
  currency?: string
  // Valor aproximado na moeda de exibição (tooltip e popover; o valor editável é sempre o nativo)
  approxLabel?: string
  // "Última alteração: 30/12 às 11:12" (ver lastBudgetChangeLabel), mostrado no popover
  lastChangeLabel?: string
  minValue?: number
  maxValue?: number
  isCBO?: boolean
  level?: 'campaign' | 'adset'
}

// Atalhos de variação do popover (em %). Cada um calcula em cima do orçamento ATUAL, sem acumular.
const QUICK_STEPS = [-30, -20, -10, 10, 20, 30]
const POPOVER_WIDTH = 340

// Largura mínima da coluna Orçamento nas tabelas: etiqueta CBO/ABO + valor/dia + lápis sem cortar.
export const BUDGET_COL_MIN_WIDTH = 200

const round2 = (n: number) => Math.round(n * 100) / 100

function parseNum(value: string): number | null {
  const n = parseFloat(value.replace(/[^\d,.-]/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/** Texto "Última alteração: 30/12 às 11:12" a partir dos registros da coluna "Últ. atualização". */
export function lastBudgetChangeLabel(snapshots?: ChangeSnapshot[]): string | undefined {
  const list = (snapshots || []).filter((s) => s.action === 'budget')
  if (list.length === 0) return undefined
  const last = list.reduce((a, b) => (new Date(b.created_at) > new Date(a.created_at) ? b : a))
  try {
    const when = new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    })
      .format(new Date(last.created_at))
      .replace(', ', ' às ')
    return `Última alteração: ${when}${last.detail?.external ? ' (fora do vmetrics)' : ''}`
  } catch {
    return undefined
  }
}

export default function BudgetEditor({
  id,
  currentBudget, // Já no valor bruto, sem conversão
  budgetType,
  onUpdate,
  disabled = false,
  currency: currencyProp = 'USD',
  approxLabel,
  lastChangeLabel,
  minValue = 0.01, // $0.01 (1 centavo)
  maxValue = 1000000,
  isCBO = false,
  level = 'campaign'
}: BudgetEditorProps) {
  const [isEditing, setIsEditing] = useState(false)
  const [budget, setBudget] = useState(currentBudget.toFixed(2))
  const [mode, setMode] = useState<'abs' | 'pct'>('abs')
  const [picked, setPicked] = useState<number | null>(null)
  const [isUpdating, setIsUpdating] = useState(false)
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; width: number } | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const triggerRef = useRef<HTMLDivElement>(null)
  const popRef = useRef<HTMLDivElement>(null)

  // Formatar valor para exibição — padrão USD/en-US do app inteiro (ver seção 25), sem conversão.
  const currency = (currencyProp || 'USD').toUpperCase()
  const formatCurrency = (value: number) => formatMoneyValue(value, currency)
  const symbol = (() => {
    try {
      return (
        new Intl.NumberFormat(currency === 'BRL' ? 'pt-BR' : 'en-US', { style: 'currency', currency })
          .formatToParts(0)
          .find((p) => p.type === 'currency')?.value ?? currency
      )
    } catch {
      return currency
    }
  })()
  const budgetLabel = budgetType === 'daily' ? 'diário' : 'total'

  // Posiciona o popover logo abaixo do campo (ou acima, se não couber); acompanha rolagem e resize.
  const place = useCallback(() => {
    const el = triggerRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const margin = 12
    const width = Math.min(POPOVER_WIDTH, window.innerWidth - margin * 2)
    const left = Math.max(margin, Math.min(r.left, window.innerWidth - width - margin))
    const height = popRef.current?.offsetHeight ?? 400
    if (r.bottom + 8 + height > window.innerHeight && r.top - 8 - height > 0) {
      setPos({ left, bottom: window.innerHeight - r.top + 8, width })
    } else {
      setPos({ left, top: Math.max(margin, Math.min(r.bottom + 8, window.innerHeight - height - margin)), width })
    }
  }, [])

  useLayoutEffect(() => {
    if (!isEditing) {
      setPos(null)
      return
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [isEditing, place])

  const popoverReady = isEditing && pos !== null
  useEffect(() => {
    if (popoverReady && inputRef.current) {
      inputRef.current.focus()
      inputRef.current.select()
    }
  }, [popoverReady])

  useEffect(() => {
    if (!isEditing) setBudget(currentBudget.toFixed(2))
  }, [currentBudget, isEditing])

  const resetEdit = () => {
    setIsEditing(false)
    setMode('abs')
    setPicked(null)
    setBudget(currentBudget.toFixed(2))
  }

  // Fecha ao clicar fora ou apertar Esc.
  useEffect(() => {
    if (!isEditing) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (popRef.current?.contains(t) || triggerRef.current?.contains(t)) return
      resetEdit()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') resetEdit()
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditing, currentBudget])

  const handleStartEdit = () => {
    if (disabled) return

    if (level === 'campaign' && !isCBO) {
      toast.error('Esta campanha não usa CBO. Edite o orçamento no nível do Conjunto de Anúncios.')
      return
    }

    if (level === 'adset' && isCBO) {
      toast.error('Esta campanha usa CBO. Edite o orçamento no nível da Campanha.')
      return
    }

    if (isEditing) return resetEdit()
    setMode('abs')
    setPicked(null)
    setBudget(currentBudget.toFixed(2))
    setIsEditing(true)
  }

  // Valor final em moeda da conta: digitado direto ($) ou calculado pela variação (%).
  const typed = parseNum(budget)
  const target = typed === null ? null : mode === 'abs' ? round2(typed) : round2(currentBudget * (1 + typed / 100))
  const current2 = round2(currentBudget)

  let hint: { text: string; tone: 'neutral' | 'up' | 'down' | 'err' } = { text: 'sem alteração', tone: 'neutral' }
  if (budget.trim() === '') {
    hint = { text: 'sem alteração', tone: 'neutral' }
  } else if (target === null) {
    hint = { text: 'valor inválido', tone: 'err' }
  } else if (target < minValue) {
    hint = { text: `valor mínimo: ${formatCurrency(minValue)}`, tone: 'err' }
  } else if (target > maxValue) {
    hint = { text: `valor máximo: ${formatCurrency(maxValue)}`, tone: 'err' }
  } else if (target !== current2) {
    const diff = round2(target - current2)
    const pct = mode === 'pct' ? (typed as number) : current2 > 0 ? (target / current2 - 1) * 100 : null
    const pctText = pct === null ? '' : ` (${pct > 0 ? '+' : '−'}${String(Math.round(Math.abs(pct) * 10) / 10).replace('.', ',')}%)`
    hint = {
      text: `${mode === 'pct' ? `Novo valor: ${formatCurrency(target)} · ` : ''}${diff > 0 ? '+' : '−'}${formatCurrency(Math.abs(diff))}${pctText}`,
      tone: diff > 0 ? 'up' : 'down'
    }
  }
  const canApply = hint.tone === 'up' || hint.tone === 'down'

  const handleSave = async () => {
    if (disabled || isUpdating) return

    if (target === null || target < minValue) {
      toast.error(`Valor mínimo: ${formatCurrency(minValue)}`)
      return
    }

    if (target > maxValue) {
      toast.error(`Valor máximo: ${formatCurrency(maxValue)}`)
      return
    }

    if (target === current2) {
      resetEdit()
      return
    }

    setIsUpdating(true)
    try {
      await onUpdate(id, target, budgetType)
      toast.success(`Orçamento ${budgetLabel} atualizado para ${formatCurrency(target)}`)
      setIsEditing(false)
      setMode('abs')
      setPicked(null)
    } catch (error: any) {
      console.error('Erro ao atualizar orçamento:', error)

      const errorMessage = error?.message || error?.error || 'Erro ao atualizar orçamento'
      toast.error(errorMessage)
    } finally {
      setIsUpdating(false)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      if (canApply) handleSave()
    } else if (e.key === 'Escape') {
      resetEdit()
    }
  }

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let value = e.target.value

    value = value.replace(/[^\d,.-]/g, '')

    const hasComma = value.includes(',')
    const hasDot = value.includes('.')

    if (hasComma && hasDot) {
      value = value.replace(/[.,]/g, (match, offset) => {
        return offset === value.lastIndexOf(match) ? match : ''
      })
    }

    setPicked(null)
    setBudget(value)
  }

  const pickStep = (p: number) => {
    setMode('abs')
    setPicked(p)
    setBudget(round2(currentBudget * (1 + p / 100)).toFixed(2))
    inputRef.current?.focus()
  }

  const switchMode = (m: 'abs' | 'pct') => {
    if (m === mode) return
    setMode(m)
    setPicked(null)
    setBudget(m === 'abs' ? currentBudget.toFixed(2) : '')
    inputRef.current?.focus()
  }

  const canEdit = !disabled && (
    (level === 'campaign' && isCBO) ||
    (level === 'adset' && !isCBO)
  )

  // Orçamento não se aplica a este nível — campanha sem CBO não tem orçamento próprio (mora nos
  // conjuntos) e conjunto de campanha com CBO idem (mora na campanha). Antes mostrava "$0.00", que
  // parecia um valor real zerado; "N/A" deixa claro que o campo simplesmente não existe aqui.
  const isNotApplicable = !disabled && (
    (level === 'campaign' && !isCBO) ||
    (level === 'adset' && isCBO)
  )

  const getTooltipMessage = () => {
    if (disabled) return 'Orçamento não pode ser editado'
    if (isNotApplicable) {
      return level === 'campaign'
        ? 'Esta campanha não usa CBO — o orçamento é definido em cada Conjunto de Anúncios'
        : 'Esta campanha usa CBO — o orçamento é definido no nível da Campanha'
    }
    return `Clique para editar orçamento ${budgetLabel}`
  }

  const hintClass = {
    neutral: 'text-gray-500 dark:text-gray-400',
    up: 'text-green-600 dark:text-green-400',
    down: 'text-amber-600 dark:text-amber-400',
    err: 'text-red-600 dark:text-red-400'
  }[hint.tone]

  return (
    <>
      <div
        ref={triggerRef}
        className={`inline-flex max-w-full items-center gap-1.5 rounded-ds-md py-0.5 pl-2 pr-1.5 transition-colors duration-150 ${
          canEdit
            ? `cursor-pointer group/budget ${
                isEditing ? 'bg-gray-100 dark:bg-white/5' : 'hover:bg-gray-100 dark:hover:bg-white/5'
              }`
            : 'cursor-not-allowed opacity-60'
        }`}
        onClick={handleStartEdit}
        title={isEditing ? undefined : [getTooltipMessage(), approxLabel ? `Exibido como ${approxLabel}` : ''].filter(Boolean).join(' · ')}
      >
        {isNotApplicable ? (
          <span className="text-sm font-medium text-gray-400 dark:text-gray-500">N/A</span>
        ) : (
          <>
            {canEdit && (
              <span className="flex-shrink-0 rounded bg-gray-200 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-gray-600 dark:bg-white/10 dark:text-gray-300">
                {level === 'campaign' ? 'CBO' : 'ABO'}
              </span>
            )}
            <span className="whitespace-nowrap border-b border-dashed border-gray-400 text-sm font-medium text-gray-900 dark:border-gray-500 dark:text-white">
              {formatCurrency(currentBudget)}
              <span className="font-normal text-gray-500 dark:text-gray-400">{budgetType === 'daily' ? '/dia' : ' total'}</span>
            </span>
          </>
        )}
        {/* Lápis à direita (padrão de todas as tabelas), em espaço reservado: a coluna não "pula" e o
            ícone nunca é cortado. Só aparece com o mouse neste campo (grupo nomeado, não na linha). */}
        <span
          className={`flex h-4 w-4 flex-shrink-0 items-center justify-center transition-opacity ${
            canEdit
              ? isEditing
                ? 'text-brand-700 opacity-100 dark:text-brand-500'
                : 'text-gray-400 opacity-0 group-hover/budget:opacity-100 dark:text-gray-400'
              : 'opacity-0'
          }`}
          aria-hidden="true"
        >
          <svg viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5">
            <path d="M12.146.146a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1 0 .708L5.707 13.5a.5.5 0 0 1-.5.5H2a.5.5 0 0 1-.5-.5v-3.207a.5.5 0 0 1 .146-.353L12.146.146zM1.5 10.5V13h2.5L12.5 4.5 10 2 1.5 10.5z"/>
          </svg>
        </span>
      </div>

      {isEditing && pos &&
        createPortal(
          <div
            ref={popRef}
            role="dialog"
            aria-label={`Orçamento ${budgetLabel}`}
            style={{ position: 'fixed', left: pos.left, top: pos.top, bottom: pos.bottom, width: pos.width }}
            className="z-[60] rounded-ds-lg border border-gray-200 bg-white p-4 shadow-2xl dark:border-gray-600 dark:bg-gray-800"
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-gray-900 dark:text-white">Orçamento {budgetLabel}</h3>
              <button
                type="button"
                onClick={resetEdit}
                disabled={isUpdating}
                aria-label="Fechar"
                className="flex h-7 w-7 items-center justify-center rounded-ds-md border border-gray-200 text-gray-500 hover:border-gray-300 hover:text-gray-900 dark:border-gray-700 dark:text-gray-400 dark:hover:border-gray-600 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-baseline justify-between text-sm text-gray-500 dark:text-gray-400">
              <span>Atual na Meta</span>
              <strong className="text-[15px] text-gray-900 dark:text-white">{formatCurrency(currentBudget)}</strong>
            </div>
            {approxLabel && (
              <p className="mt-1 text-[11px] leading-snug text-gray-500 dark:text-gray-400">
                {approxLabel} · na Meta o valor é em {currency}
              </p>
            )}
            {lastChangeLabel && (
              <p className="mt-2.5 border-t border-gray-200 pt-2.5 text-[11px] text-gray-500 dark:border-gray-700 dark:text-gray-400">
                {lastChangeLabel}
              </p>
            )}

            <div className="mt-3 grid grid-cols-6 gap-1.5">
              {QUICK_STEPS.map((p) => {
                const selected = picked === p && canApply
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => pickStep(p)}
                    disabled={isUpdating}
                    className={`rounded-ds-md border py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${
                      p < 0 ? 'text-amber-600 dark:text-amber-400' : 'text-green-600 dark:text-green-400'
                    } ${
                      selected
                        ? 'border-brand-600 bg-brand-500/10 dark:border-brand-500'
                        : 'border-gray-200 bg-gray-50 hover:border-gray-300 hover:bg-gray-100 dark:border-gray-700 dark:bg-white/5 dark:hover:border-gray-600 dark:hover:bg-white/10'
                    }`}
                  >
                    {p > 0 ? '+' : '−'}{Math.abs(p)}%
                  </button>
                )
              })}
            </div>

            <div className="mb-1.5 mt-4 flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
              <span>Novo orçamento</span>
              <div className="inline-flex overflow-hidden rounded-ds-md border border-gray-200 dark:border-gray-700">
                {(['abs', 'pct'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => switchMode(m)}
                    className={`px-3 py-1 text-xs ${
                      mode === m
                        ? 'bg-brand-500 font-semibold text-black'
                        : 'text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white'
                    }`}
                  >
                    {m === 'abs' ? symbol : '%'}
                  </button>
                ))}
              </div>
            </div>

            <div
              className={`flex items-center gap-2 rounded-ds-md border bg-white px-3 dark:bg-gray-900 ${
                hint.tone === 'err'
                  ? 'border-red-500 ring-1 ring-red-500'
                  : 'border-gray-300 focus-within:border-brand-600 focus-within:ring-1 focus-within:ring-brand-600 dark:border-gray-600 dark:focus-within:border-brand-500 dark:focus-within:ring-brand-500'
              }`}
            >
              {mode === 'abs' && <span className="text-sm text-gray-500 dark:text-gray-400">{symbol}</span>}
              <input
                ref={inputRef}
                type="text"
                inputMode="decimal"
                value={budget}
                onChange={handleInputChange}
                onKeyDown={handleKeyDown}
                placeholder={mode === 'abs' ? '0.00' : 'ex.: 15 ou -15'}
                disabled={isUpdating}
                autoComplete="off"
                className="min-w-0 flex-1 border-0 bg-transparent py-2.5 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-0 dark:text-white"
              />
              {mode === 'pct' && <span className="text-sm text-gray-500 dark:text-gray-400">%</span>}
            </div>
            <div className={`mt-1.5 min-h-[18px] text-xs ${hintClass}`}>{hint.text}</div>

            <div className="mt-3.5 flex justify-end gap-2">
              <button
                type="button"
                onClick={resetEdit}
                disabled={isUpdating}
                className="rounded-ds-md border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-white/5"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={!canApply || isUpdating}
                className="inline-flex items-center gap-1.5 rounded-ds-md bg-brand-500 px-4 py-2 text-sm font-semibold text-black hover:bg-brand-600 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isUpdating && <Loader2 className="h-4 w-4 animate-spin" />}
                Aplicar
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  )
}
