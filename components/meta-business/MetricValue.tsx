'use client'

import React from 'react'

/**
 * Cores de resultado nas métricas das tabelas do Gerenciador (padrão vmetrics, inspirado na Deu ROI):
 * - Lucro: texto em negrito — verde quando positivo, vermelho quando negativo (com "-" antes da moeda),
 *   neutro quando zero.
 * - ROAS de Compra: texto em negrito, sem fundo — verde quando > 1,00 (deu lucro), vermelho quando
 *   < 1,00 (prejuízo), neutro exatamente no ponto de equilíbrio (1,00).
 * As demais métricas passam direto, sem alteração.
 */
const TEXT_TONE = {
  positive: 'text-green-600 dark:text-green-400',
  negative: 'text-red-600 dark:text-red-400',
  neutral: ''
}

interface MetricValueProps {
  metricId: string
  value: unknown
  /** Texto já formatado pela tabela (usado quando a métrica não tem cor própria). */
  formatted: React.ReactNode
  /** Formata dinheiro na moeda de exibição ativa (para escrever o Lucro negativo como "-R$ 20,41"). */
  formatMoney?: (value: number) => string
}

export default function MetricValue({ metricId, value, formatted, formatMoney }: MetricValueProps) {
  if (metricId !== 'profit' && metricId !== 'purchase_roas') return <>{formatted}</>
  if (value === null || value === undefined || value === '') return <>{formatted}</>
  const num = typeof value === 'number' ? value : parseFloat(String(value))
  if (isNaN(num)) return <>{formatted}</>

  if (metricId === 'profit') {
    const tone = num > 0.005 ? 'positive' : num < -0.005 ? 'negative' : 'neutral'
    const text = num < 0 && formatMoney ? `-${formatMoney(Math.abs(num))}` : formatted
    return <span className={`font-semibold ${TEXT_TONE[tone]}`}>{text}</span>
  }

  // purchase_roas: compara já arredondado a 2 casas (é o que o usuário vê).
  const rounded = Math.round(num * 100) / 100
  const tone = rounded > 1 ? 'positive' : rounded < 1 ? 'negative' : 'neutral'
  return <span className={`font-semibold ${TEXT_TONE[tone]}`}>{formatted}</span>
}
