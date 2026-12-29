'use client'

import { useEffect, useRef, useState } from 'react'
import { SlidersHorizontal } from 'lucide-react'

/**
 * Funil de performance do Dashboard: Impressões → Cliques no link → Page View → Initiate Checkout (IC)
 * → Conversões, com a taxa de passagem e a perda de cada etapa, o CUSTO de cada etapa (gasto ÷ valor
 * da etapa; CPM nas impressões e CPA nas compras), o agrupamento em duas fases ("Anúncio e página" e
 * "Checkout e pagamento") e conclusões em uma linha no rodapé. Ideias inspiradas no funil da Deu ROI.
 * O botão "Etapas" escolhe quais etapas aparecem (mínimo 2; a escolha fica salva no navegador).
 *
 * Desktop: funil horizontal contínuo (cada segmento é um trapézio que termina na altura em que o
 * próximo começa). Mobile: o mesmo funil na vertical.
 * O formato (larguras/alturas) é ESTILIZADO — igual para qualquer dado, senão as compras
 * ficariam invisíveis perto de milhões de impressões. Os números e % são sempre os reais.
 */

type StageKey = 'impressions' | 'clicks' | 'pageViews' | 'checkouts' | 'conversions'

interface Stage {
  key: StageKey
  label: string
  short: string
  value: number
  group: 'ad' | 'checkout'
  costLabel: string
  /** Custo da etapa na moeda de exibição (null = sem base para calcular). */
  cost: number | null
}

interface Props {
  impressions: number
  linkClicks: number
  pageViews: number
  checkouts: number
  conversions: number
  /** Gasto total do período, já na moeda de exibição. */
  spend: number
  /** ROI do período em % ((receita − gasto) ÷ gasto); null se não houve gasto. */
  roiPercent: number | null
  valueFormatter: (value: number) => string
}

const STORAGE_KEY = 'vmetrics_funnel_stages'
const ALL_KEYS: StageKey[] = ['impressions', 'clicks', 'pageViews', 'checkouts', 'conversions']

const fmtInt = (n: number) => n.toLocaleString('pt-BR')
const fmtPct = (n: number) => {
  const d = n > 0 && n < 1 ? 2 : 1 // taxas pequenas (ex.: 0,04%) não podem virar "0,0%"
  return `${n.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d })}%`
}

// Tamanho (em % do máximo) de cada segmento: [lado esquerdo, lado direito]. Cada segmento afunila
// bastante por dentro e o próximo recomeça um pouco menor (como na referência de funil). Com menos de
// 5 etapas visíveis, os valores são interpolados entre estes 5 pontos.
const SEG: [number, number][] = [
  [100, 74],
  [72, 50],
  [48, 36],
  [34, 27],
  [25, 19]
]

// Mobile: afunila menos que no desktop para o texto das etapas finais caber.
const SEG_MOBILE: [number, number][] = [
  [100, 80],
  [78, 62],
  [60, 48],
  [46, 38],
  [36, 30]
]

function segmentFor(table: [number, number][], i: number, n: number): [number, number] {
  if (n === table.length) return table[i]
  const f = n <= 1 ? 0 : (i * (table.length - 1)) / (n - 1)
  const lo = Math.floor(f)
  const hi = Math.min(Math.ceil(f), table.length - 1)
  const t = f - lo
  return [
    table[lo][0] + (table[hi][0] - table[lo][0]) * t,
    table[lo][1] + (table[hi][1] - table[lo][1]) * t
  ]
}

// Desktop
const FUNNEL_H = 240 // altura máxima do funil (px)
const GAP = 10 // vão entre segmentos

export default function PerformanceFunnel({
  impressions,
  linkClicks,
  pageViews,
  checkouts,
  conversions,
  spend,
  roiPercent,
  valueFormatter
}: Props) {
  const [selected, setSelected] = useState<StageKey[]>(ALL_KEYS)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  // Escolha de etapas salva no navegador (sem localStorage no servidor/preview: tudo em try/catch).
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY)
      const parsed = raw ? (JSON.parse(raw) as string[]) : null
      const valid = parsed?.filter((k): k is StageKey => (ALL_KEYS as string[]).includes(k))
      if (valid && valid.length >= 2) setSelected(ALL_KEYS.filter((k) => valid.includes(k)))
    } catch {
      /* sem preferência salva */
    }
  }, [])

  useEffect(() => {
    if (!menuOpen) return
    const onClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [menuOpen])

  const toggleStage = (key: StageKey) => {
    const next = selected.includes(key) ? selected.filter((k) => k !== key) : ALL_KEYS.filter((k) => k === key || selected.includes(k))
    if (next.length < 2) return
    setSelected(next)
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      /* ignora */
    }
  }

  const costOf = (value: number, perThousand = false): number | null =>
    value > 0 && spend > 0 ? (perThousand ? (spend / value) * 1000 : spend / value) : null

  const allStages: Stage[] = [
    { key: 'impressions', label: 'Impressões', short: 'Impressões', value: impressions, group: 'ad', costLabel: 'por mil impressões', cost: costOf(impressions, true) },
    { key: 'clicks', label: 'Cliques no link', short: 'Cliques', value: linkClicks, group: 'ad', costLabel: 'por clique', cost: costOf(linkClicks) },
    { key: 'pageViews', label: 'Page View', short: 'Page View', value: pageViews, group: 'ad', costLabel: 'por page view', cost: costOf(pageViews) },
    { key: 'checkouts', label: 'IC', short: 'IC', value: checkouts, group: 'checkout', costLabel: 'por checkout', cost: costOf(checkouts) },
    { key: 'conversions', label: 'Conversões', short: 'Conversões', value: conversions, group: 'checkout', costLabel: 'por compra', cost: costOf(conversions) }
  ]
  const stages = allStages.filter((s) => selected.includes(s.key))
  const n = stages.length

  // Taxa de passagem da etapa visível anterior para esta (rate null = sem base para calcular).
  const steps = stages.map((s, i) => {
    if (i === 0) return null
    const prev = stages[i - 1].value
    if (prev <= 0) return { rate: null as number | null, loss: null as number | null, hint: '' }
    const rate = (s.value / prev) * 100
    return {
      rate,
      loss: Math.max(0, 100 - rate),
      hint: `${fmtInt(s.value)} de ${fmtInt(prev)} (${stages[i - 1].short} → ${s.short})`
    }
  })

  const adCount = stages.filter((s) => s.group === 'ad').length
  const checkoutCount = n - adCount

  const StepInfo = ({ i, align = 'center' }: { i: number; align?: 'center' | 'start' }) => {
    const step = steps[i]
    if (!step) return null
    return (
      <div
        className={`flex flex-col leading-tight ${align === 'center' ? 'items-center' : 'items-start'}`}
        title={step.hint || undefined}
      >
        <span className="rounded-full bg-gray-100 dark:bg-gray-700 px-3 py-0.5 text-sm font-semibold text-gray-900 dark:text-white tabular-nums">
          {step.rate === null ? '—' : fmtPct(step.rate)}
        </span>
        <span className="mt-0.5 text-xs text-gray-500 dark:text-gray-400 tabular-nums">
          {step.loss === null ? '' : `perda ${fmtPct(step.loss)}`}
        </span>
      </div>
    )
  }

  const CostInfo = ({ stage }: { stage: Stage }) => (
    <div className="flex flex-col items-center leading-tight">
      <span className="text-sm font-semibold text-gray-900 dark:text-white tabular-nums">
        {stage.cost === null ? '—' : valueFormatter(stage.cost)}
      </span>
      <span className="text-[11px] text-gray-500 dark:text-gray-400">{stage.costLabel}</span>
    </div>
  )

  // Trapézio i no viewBox 1000 x 100 (centralizado em y = 50).
  const segW = 1000 / n
  const trapezoid = (i: number) => {
    const x1 = i * segW + GAP / 2
    const x2 = (i + 1) * segW - GAP / 2
    const [l, r] = segmentFor(SEG, i, n)
    const a = l / 2
    const b = r / 2
    return `${x1},${50 - a} ${x2},${50 - b} ${x2},${50 + b} ${x1},${50 + a}`
  }
  const fill = (i: number) => (i % 2 === 0 ? 'fill-brand-500' : 'fill-brand-600')
  const bg = (i: number) => (i % 2 === 0 ? 'bg-brand-500' : 'bg-brand-600')

  // Conclusões em uma linha (calculadas sobre os totais, independem das etapas visíveis).
  const insights: string[] = []
  if (pageViews > 0 && conversions > 0) insights.push(`${fmtPct((conversions / pageViews) * 100)} das visitas viraram compra`)
  if (checkouts > 0 && conversions > 0) {
    const perSale = checkouts / conversions
    insights.push(`${perSale.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} checkouts por compra`)
  }

  return (
    <div>
      {/* Botão "Etapas": escolhe quais etapas aparecem no funil */}
      <div className="flex justify-end mb-2">
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="flex items-center gap-1.5 rounded-ds-md border border-gray-300 dark:border-gray-600 px-2.5 py-1 text-xs text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Etapas
          </button>
          {menuOpen && (
            <div className="absolute right-0 z-20 mt-1 w-48 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-lg py-1">
              {allStages.map((s) => {
                const checked = selected.includes(s.key)
                const locked = checked && n <= 2
                return (
                  <label
                    key={s.key}
                    className={`flex items-center gap-2 px-3 py-1.5 text-sm text-gray-700 dark:text-gray-200 ${locked ? 'opacity-60' : 'cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700'}`}
                    title={locked ? 'Mantenha ao menos 2 etapas' : undefined}
                  >
                    <input type="checkbox" checked={checked} disabled={locked} onChange={() => toggleStage(s.key)} />
                    {s.label}
                  </label>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {/* ===== Desktop (horizontal, centralizado em largura reduzida) ===== */}
      <div className="hidden md:block mx-auto w-full max-w-2xl">
        {/* Fases: "Anúncio e página" | "Checkout e pagamento" */}
        <div className="flex mb-2 text-[11px] text-gray-500 dark:text-gray-400">
          {adCount > 0 && (
            <div style={{ width: `${(adCount / n) * 100}%` }} className="flex items-center gap-2 pr-2">
              <span className="whitespace-nowrap font-medium text-brand-700 dark:text-brand-400">Anúncio e página</span>
              <span className="h-px flex-1 bg-gray-200 dark:bg-gray-700" />
            </div>
          )}
          {checkoutCount > 0 && (
            <div
              style={{ width: `${(checkoutCount / n) * 100}%` }}
              className={`flex items-center gap-2 pl-2 ${adCount > 0 ? 'border-l border-dashed border-gray-300 dark:border-gray-600' : ''}`}
            >
              <span className="whitespace-nowrap font-medium">Checkout e pagamento</span>
              <span className="h-px flex-1 bg-gray-200 dark:bg-gray-700" />
            </div>
          )}
        </div>

        <div className="relative w-full" style={{ height: FUNNEL_H }}>
          <svg viewBox="0 0 1000 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden="true">
            {stages.map((s, i) => (
              <polygon key={s.key} points={trapezoid(i)} className={fill(i)} />
            ))}
          </svg>

          {/* Número + nome da etapa dentro de cada segmento */}
          {stages.map((s, i) => (
            <div
              key={`v${s.key}`}
              className="absolute -translate-y-1/2 px-1 text-center text-black"
              style={{ left: `${(i * 100) / n}%`, width: `${100 / n}%`, top: '50%' }}
            >
              <div className={`${fmtInt(s.value).length >= 9 ? 'text-base' : fmtInt(s.value).length >= 7 ? 'text-lg' : 'text-xl'} font-bold leading-tight tabular-nums`}>{fmtInt(s.value)}</div>
              <div className="text-[11px] font-semibold leading-tight opacity-80">{s.label}</div>
            </div>
          ))}
        </div>

        {/* Taxa de passagem (e perda) de cada etapa em relação à anterior */}
        <div className="mt-3 grid" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
          {stages.map((s, i) => (
            <div key={`r${s.key}`} className="flex justify-center">
              {i > 0 && <StepInfo i={i} />}
            </div>
          ))}
        </div>

        {/* Custo de cada etapa (gasto ÷ valor da etapa) */}
        <div className="mt-4 grid border-t border-gray-100 dark:border-gray-700 pt-3" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
          {stages.map((s) => (
            <div key={`c${s.key}`} className="flex justify-center">
              <CostInfo stage={s} />
            </div>
          ))}
        </div>
      </div>

      {/* ===== Mobile (vertical) ===== */}
      <div className="md:hidden flex flex-col">
        {stages.map((s, i) => {
          const [top, bottom] = segmentFor(SEG_MOBILE, i, n)
          const clip = `polygon(${(100 - top) / 2}% 0, ${(100 + top) / 2}% 0, ${(100 + bottom) / 2}% 100%, ${(100 - bottom) / 2}% 100%)`
          return (
            <div key={s.key}>
              {i > 0 && (
                <div className="flex justify-center py-1.5">
                  <StepInfo i={i} />
                </div>
              )}
              <div
                className={`${bg(i)} flex flex-col items-center justify-center text-black`}
                style={{ clipPath: clip, height: 68 }}
              >
                <span className="text-[11px] font-semibold leading-none opacity-80">{s.short}</span>
                <span className="mt-1 text-lg font-bold leading-none tabular-nums">{fmtInt(s.value)}</span>
              </div>
              <div className="mt-1 text-center text-[11px] text-gray-500 dark:text-gray-400 tabular-nums">
                {s.cost === null ? '—' : valueFormatter(s.cost)} {s.costLabel}
              </div>
            </div>
          )
        })}
      </div>

      {/* Conclusões em uma linha */}
      {(insights.length > 0 || roiPercent !== null) && (
        <div className="mx-auto mt-4 flex w-full max-w-2xl flex-wrap items-center gap-x-4 gap-y-1 border-t border-gray-100 dark:border-gray-700 pt-3 text-xs text-gray-500 dark:text-gray-400">
          {insights.map((text) => (
            <span key={text}>{text}</span>
          ))}
          {roiPercent !== null && (
            <span className="ml-auto flex items-center gap-1">
              ROI
              <span className={`rounded-full px-2 py-0.5 font-semibold tabular-nums ${roiPercent >= 0 ? 'bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-400' : 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-400'}`}>
                {roiPercent >= 0 ? '+' : '−'}
                {Math.abs(roiPercent).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%
              </span>
            </span>
          )}
        </div>
      )}
    </div>
  )
}
