'use client'

import { useState } from 'react'
import { motion } from 'framer-motion'
import { 
  Play, 
  Pause, 
  Archive, 
  Image as ImageIcon,
  Video,
  Settings, 
  Check, 
  X,
  AlertCircle,
  Eye
} from 'lucide-react'
import { MetaAd } from '@/lib/types'
import { MetricConfig } from '@/lib/metrics-config'
import StatusToggle from './StatusToggle'
import NameEditor from './NameEditor'
import ColumnResizeHandle from './ColumnResizeHandle'
import MetricsColumn from './MetricsColumn'
import { useTableSort } from '@/hooks/useTableSort'
import { metricValueOf, totalHasNoBase } from '@/lib/metric-display'
import { useCurrency } from '@/contexts/CurrencyContext'
import MetricValue from './MetricValue'
import { useResizableColumns } from '@/hooks/useResizableColumns'
import toast from 'react-hot-toast'

interface AdsTableProps {
  ads: MetaAd[]
  selectedAds: Set<string>
  onSelectionChange: (selected: Set<string>) => void
  onStatusToggle: (type: 'campaigns' | 'adsets' | 'ads', id: string, currentStatus: string) => void
  onNameUpdate: (type: 'campaigns' | 'adsets' | 'ads', id: string, name: string) => void
  onBulkStatusUpdate: (type: 'campaigns' | 'adsets' | 'ads', status: string) => void
  metrics?: MetricConfig[]
  showMetrics?: boolean
}

interface RatioMetricConfig {
  numerator: string
  denominator: string
  multiplier?: number
}

export default function AdsTable({
  ads,
  selectedAds,
  onSelectionChange,
  onStatusToggle,
  onNameUpdate,
  onBulkStatusUpdate,
  metrics = [],
  showMetrics = false
}: AdsTableProps) {
  
  // Debug: verificar métricas recebidas
  console.log('📊 AdsTable - Métricas recebidas:', metrics.filter(m => m.visible).map(m => m.label))
  console.log('📊 AdsTable - showMetrics:', showMetrics)

  // Funções de formatação
  // Moeda de exibição (US$/R$) escolhida no seletor — ver contexts/CurrencyContext.tsx. Os itens que
  // chegam aqui já vêm convertidos (item a item, antes de somar os totais).
  const { formatMoney: formatCurrency, formatCount: formatNumber, activeCurrency } = useCurrency()

  const formatPercentage = (value: number) => {
    return `${value.toFixed(2)}%`
  }

  const formatMetricValue = (value: any, type: 'number' | 'currency' | 'percentage' | 'text', metricId?: string) => {
    if (value === null || value === undefined || value === '') return '-'

    // Tipo 'text' (ex.: ID da Campanha) nunca passa por parseFloat/Number — um ID da Meta costuma
    // ter 15+ dígitos, acima de Number.MAX_SAFE_INTEGER, e convertê-lo pra number arriscaria
    // perder precisão e exibir um ID diferente do real.
    if (type === 'text') return String(value)

    const numValue = typeof value === 'number' ? value : parseFloat(value)

    if (isNaN(numValue)) return '-'

    // Frequência e ROAS de Compra: arredonda pra 2 casas decimais (ex.: 1.185 -> "1.19", 1.053 ->
    // "1.05"), igual ao Gerenciador de Anúncios nativo — o formatNumber genérico abaixo deixava
    // até 3 casas por padrão.
    if (metricId === 'frequency' || metricId === 'purchase_roas') return numValue.toFixed(2)

    switch (type) {
      case 'currency':
        return formatCurrency(numValue)
      case 'percentage':
        return formatPercentage(numValue)
      default:
        return formatNumber(numValue)
    }
  }

  // Linha de totais no rodapé — mesmo padrão de CampaignsTable.tsx. Anúncios não têm coluna de
  // orçamento (ele é definido no conjunto/campanha).
  const visibleMetrics = metrics.filter(m => m.visible)
  // Metricas de razao (custo-por-X, CTR-familia, ROAS, frequencia): somar ou fazer media simples
  // das linhas esta matematicamente errado - ex.: CPM do total NAO e a soma dos CPMs de cada
  // linha. O correto, e o que o proprio Gerenciador de Anuncios da Meta faz na linha de totais, e
  // recalcular a razao a partir dos totais reais de numerador/denominador das linhas visiveis
  // (ex.: total gasto / total de impressoes * 1000 para CPM). `multiplier` cobre os casos que nao
  // sao uma razao direta (CPM x1000, CTRs em % x100).
  const RATIO_METRICS: Record<string, RatioMetricConfig> = {
    cpc: { numerator: 'spend', denominator: 'clicks' },
    cost_per_inline_link_click: { numerator: 'spend', denominator: 'inline_link_clicks' },
    cpm: { numerator: 'spend', denominator: 'impressions', multiplier: 1000 },
    cost_per_conversion: { numerator: 'spend', denominator: 'conversions' },
    cost_per_initiate_checkout: { numerator: 'spend', denominator: 'initiate_checkout' },
    cost_per_landing_page_view: { numerator: 'spend', denominator: 'landing_page_view' },
    purchase_roas: { numerator: 'conversion_values', denominator: 'spend' },
    frequency: { numerator: 'impressions', denominator: 'reach' },
    ctr: { numerator: 'clicks', denominator: 'impressions', multiplier: 100 },
    unique_ctr: { numerator: 'unique_clicks', denominator: 'reach', multiplier: 100 },
    inline_link_click_ctr: { numerator: 'inline_link_clicks', denominator: 'impressions', multiplier: 100 },
    unique_inline_link_click_ctr: { numerator: 'unique_inline_link_clicks', denominator: 'reach', multiplier: 100 },

    // Funil de vídeo (Hook/Body/CTA) — ver lib/metrics-config.ts pras fórmulas e descrições.
    video_hook_rate: { numerator: 'video_views_3s', denominator: 'impressions', multiplier: 100 },
    video_hook_retention: { numerator: 'video_views_3s', denominator: 'video_play_actions', multiplier: 100 },
    video_hook_play_rate: { numerator: 'video_play_actions', denominator: 'impressions', multiplier: 100 },
    video_body_retention: { numerator: 'video_p75_watched_actions', denominator: 'video_play_actions', multiplier: 100 },
    video_body_conversion: { numerator: 'conversions', denominator: 'video_p75_watched_actions', multiplier: 100 },
    video_cta_rate: { numerator: 'inline_link_clicks', denominator: 'video_p75_watched_actions', multiplier: 100 },

    // Métricas derivadas (ver lib/extra-metrics.ts): sempre razão entre totais das linhas.
    average_ticket: { numerator: 'conversion_values', denominator: 'conversions' },
    connect_rate: { numerator: 'landing_page_view', denominator: 'inline_link_clicks', multiplier: 100 },
    page_conversion_rate: { numerator: 'initiate_checkout', denominator: 'landing_page_view', multiplier: 100 },
    overall_conversion_rate: { numerator: 'conversions', denominator: 'landing_page_view', multiplier: 100 },
    arpu: { numerator: 'conversion_values', denominator: 'landing_page_view' },
    revenue_per_click: { numerator: 'conversion_values', denominator: 'inline_link_clicks' },
    order_bump_rate: { numerator: 'order_bumps', denominator: 'order_bump_base', multiplier: 100 },
    upsell_rate: { numerator: 'upsells', denominator: 'upsell_base', multiplier: 100 },
    checkout_to_purchase_rate: { numerator: 'conversions', denominator: 'initiate_checkout', multiplier: 100 },
    cost_per_add_to_cart: { numerator: 'spend', denominator: 'add_to_cart' },
    cost_per_view_content: { numerator: 'spend', denominator: 'view_content' },
    cost_per_outbound_click: { numerator: 'spend', denominator: 'outbound_clicks' },
    cost_per_thruplay: { numerator: 'spend', denominator: 'video_thruplay' },
    video_hold_rate: { numerator: 'video_thruplay', denominator: 'video_views_3s', multiplier: 100 },
    video_retention_25: { numerator: 'video_p25_watched_actions', denominator: 'video_views_3s', multiplier: 100 },
    video_retention_50: { numerator: 'video_p50_watched_actions', denominator: 'video_views_3s', multiplier: 100 },
    video_retention_75: { numerator: 'video_p75_watched_actions', denominator: 'video_views_3s', multiplier: 100 },
    video_retention_100: { numerator: 'video_p100_watched_actions', denominator: 'video_views_3s', multiplier: 100 },
    cost_per_messaging_conversation: { numerator: 'spend', denominator: 'messaging_conversations' },
    cost_per_messaging_new_contact: { numerator: 'spend', denominator: 'messaging_new_contacts' }
  }

  const NON_ADDITIVE_METRICS = new Set(['reach', 'frequency', 'unique_clicks', 'unique_ctr', 'unique_inline_link_clicks', 'unique_inline_link_click_ctr'])
  const metricTotals = visibleMetrics.map((metric) => {
    // Campos de texto (ex.: ID da Campanha) não têm soma/média com leitura útil.
    if (metric.type === 'text') return null
    // Alcance/frequência e métricas de pessoas únicas não são aditivas: a soma das linhas conta a mesma
    // pessoa várias vezes (ex.: alcance 64.981 nas linhas x 43.058 reais na Meta). Com mais de uma linha
    // o total fica em "-"; com uma linha só o valor da própria linha é exato.
    if (NON_ADDITIVE_METRICS.has(metric.id) && ads.length > 1) return null
    // Métrica de vídeo/funil sem base em nenhuma linha (ex.: só anúncios de imagem): "-".
    if (totalHasNoBase(ads as any[], metric.id)) return null
    const ratio = RATIO_METRICS[metric.id]
    if (ratio) {
      let totalNumerator = 0
      let totalDenominator = 0
      let hasData = false
      for (const row of ads) {
        const num = (row as any)[ratio.numerator]
        const den = (row as any)[ratio.denominator]
        if (typeof num === 'number' && !isNaN(num)) {
          totalNumerator += num
          hasData = true
        }
        if (typeof den === 'number' && !isNaN(den)) totalDenominator += den
      }
      if (!hasData || totalDenominator === 0) return null
      return (totalNumerator / totalDenominator) * (ratio.multiplier ?? 1)
    }

    const values = ads
      .map((a) => (a as any)[metric.id])
      .map((v) => (typeof v === 'number' ? v : parseFloat(v)))
      .filter((v) => !isNaN(v))
    if (values.length === 0) return null
    const sum = values.reduce((s, v) => s + v, 0)
    return metric.type === 'percentage' ? sum / values.length : sum
  })

  // Ordenação por coluna (clique no cabeçalho) — ver hooks/useTableSort.ts. Anúncios não têm
  // coluna de orçamento.
  const { sortConfig, handleSort, sortedRows: sortedAds } = useTableSort<MetaAd>(ads, 'name', (row, key) => metricValueOf(row, key))

  // Largura ajustável (arrastar + duplo-clique pra ajustar ao conteúdo) das colunas Nome
  // e de cada métrica visível — ver hooks/useResizableColumns.ts.
  const { getWidth, startResize, autoFit, resizingId } = useResizableColumns('ads')
  const nameColWidth = getWidth('name', 240)
  const handleAutoFitName = () => autoFit('name', [...ads.map(a => a.name), 'Anúncio'])

  const handleSelectAll = () => {
    if (selectedAds.size === ads.length) {
      onSelectionChange(new Set())
    } else {
      onSelectionChange(new Set(ads.map(a => a.id)))
    }
  }

  const handleSelectAd = (adId: string) => {
    const newSelection = new Set(selectedAds)
    if (newSelection.has(adId)) {
      newSelection.delete(adId)
    } else {
      newSelection.add(adId)
    }
    onSelectionChange(newSelection)
  }

  const handleStatusToggle = async (adId: string, currentStatus: string) => {
    await onStatusToggle('ads', adId, currentStatus)
  }

  const getCreativeType = (creative: MetaAd['creative']) => {
    if (creative.object_story_spec?.link_data?.video_id) {
      return 'video'
    }
    if (creative.object_story_spec?.link_data?.image_hash) {
      return 'image'
    }
    return 'unknown'
  }

  const getCreativeIcon = (creative: MetaAd['creative']) => {
    const type = getCreativeType(creative)
    switch (type) {
      case 'video':
        return <Video className="w-4 h-4 text-blue-600" />
      case 'image':
        return <ImageIcon className="w-4 h-4 text-green-600" />
      default:
        return <Eye className="w-4 h-4 text-gray-400" />
    }
  }

  const getCreativeThumbnail = (creative: MetaAd['creative']) => {
    if (creative.thumbnail_url) {
      return creative.thumbnail_url
    }
    
    // Fallback para imagem padrão baseada no tipo
    const type = getCreativeType(creative)
    if (type === 'video') {
      return 'https://via.placeholder.com/60x60/3B82F6/FFFFFF?text=V'
    }
    if (type === 'image') {
      return 'https://via.placeholder.com/60x60/10B981/FFFFFF?text=I'
    }
    
    return 'https://via.placeholder.com/60x60/6B7280/FFFFFF?text=?'
  }

  if (ads.length === 0) {
    return (
      <div className="space-y-4">
        {/* Cabeçalho da tabela mesmo sem dados */}
        <div className="overflow-x-auto">
          <table className="min-w-full table-col-dividers">
            <thead className="sticky top-0 z-30 bg-gray-50 dark:bg-gray-700">
              <tr>
                <th className="md:sticky md:left-0 z-20 w-12 bg-gray-50 dark:bg-gray-700 px-6 py-3 text-left align-bottom">
                  <input
                    type="checkbox"
                    disabled
                    className="rounded border-gray-300 text-brand-500 focus:ring-brand-500"
                  />
                </th>
                <th className="md:sticky md:left-12 z-20 w-24 bg-gray-50 dark:bg-gray-700 px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider whitespace-nowrap align-bottom">
                  Status
                </th>
                <th
                  className="md:sticky md:left-[144px] z-20 bg-gray-50 dark:bg-gray-700 md:shadow-[inset_-2px_0_0_0_rgba(100,116,139,0.4)] md:dark:shadow-[inset_-2px_0_0_0_rgba(148,163,184,0.4)] px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider whitespace-nowrap align-bottom"
                  style={{ width: nameColWidth, minWidth: nameColWidth, maxWidth: nameColWidth }}
                >
                  Anúncio
                  <ColumnResizeHandle
                    onMouseDown={startResize('name', nameColWidth)}
                    onDoubleClick={handleAutoFitName}
                    isResizing={resizingId === 'name'}
                  />
                </th>
                {showMetrics && metrics.filter(m => m.visible).map((metric) => {
                  const metricColWidth = getWidth(metric.id, 150)
                  return (
                    <th
                      key={metric.id}
                      className="relative px-3 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-normal leading-tight align-bottom"
                      style={{ width: metricColWidth, minWidth: metricColWidth, maxWidth: metricColWidth }}
                    >
                      <span title={metric.label} className="block line-clamp-2">{metric.label}</span>
                      <ColumnResizeHandle
                        onMouseDown={startResize(metric.id, metricColWidth)}
                        onDoubleClick={() => autoFit(metric.id, [
                          ...ads.map(a => formatMetricValue(metricValueOf(a, metric.id), metric.type, metric.id)),
                          metric.label
                        ])}
                        isResizing={resizingId === metric.id}
                      />
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody className="bg-white dark:bg-gray-800">
              <tr>
                <td colSpan={3 + (showMetrics ? metrics.filter(m => m.visible).length : 0)} className="px-6 py-12 text-center">
                  <div className="flex flex-col items-center">
                    <Eye className="w-12 h-12 text-gray-400 mb-4" />
                    <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-2">
                      Nenhum anúncio encontrado
                    </h3>
                    <p className="text-gray-600 dark:text-gray-400">
                      Não há anúncios disponíveis para o período selecionado.
                    </p>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    )
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col">

      {/* Tabela — altura limitada com rolagem própria (max-h + overflow-y-auto) para que a linha
          de totais no rodapé possa ficar fixa (sticky) enquanto as linhas passam por baixo dela. */}
      {/* Área de rolagem única (horizontal + vertical) — a tentativa de separar isso em dois
          contêineres não resolveu o leve efeito visual de "colunas se empurrando" no scroll
          lateral (é um comportamento residual do próprio navegador ao combinar cabeçalho fixo +
          colunas fixas, sem impacto funcional), então voltamos à versão mais simples: flex-1
          min-h-0 continua fazendo a tabela ocupar exatamente a primeira dobra disponível. */}
      <div className="overflow-x-auto overflow-y-auto flex-1 min-h-0">
        <table className="min-w-full table-col-dividers">
          <thead className="sticky top-0 z-30 bg-gray-50 dark:bg-gray-700">
            <tr>
              <th className="md:sticky md:left-0 z-20 w-12 bg-gray-50 dark:bg-gray-700 px-6 py-3 text-left align-bottom">
                <input
                  type="checkbox"
                  checked={selectedAds.size === ads.length && ads.length > 0}
                  onChange={handleSelectAll}
                  className="rounded border-gray-300 text-brand-500 focus:ring-brand-500"
                />
              </th>
              <th className="md:sticky md:left-12 z-20 w-24 bg-gray-50 dark:bg-gray-700 px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider whitespace-nowrap align-bottom">
                Status
              </th>
              <th
                onClick={() => handleSort('name')}
                title={sortConfig?.key === 'name' ? `Ordenado ${sortConfig.direction === 'asc' ? 'A→Z' : 'Z→A'} — clique para inverter` : 'Clique para ordenar'}
                className={`md:sticky md:left-[144px] z-20 bg-gray-50 dark:bg-gray-700 md:shadow-[inset_-2px_0_0_0_rgba(100,116,139,0.4)] md:dark:shadow-[inset_-2px_0_0_0_rgba(148,163,184,0.4)] px-6 py-3 text-left text-xs font-medium uppercase tracking-wider whitespace-nowrap align-bottom cursor-pointer select-none hover:text-gray-700 dark:hover:text-gray-200 ${sortConfig?.key === 'name' ? 'text-brand-600 dark:text-brand-400 font-semibold' : 'text-gray-500 dark:text-gray-400'}`}
                style={{ width: nameColWidth, minWidth: nameColWidth, maxWidth: nameColWidth }}
              >
                Anúncio
                <ColumnResizeHandle
                  onMouseDown={startResize('name', nameColWidth)}
                  onDoubleClick={handleAutoFitName}
                  isResizing={resizingId === 'name'}
                />
              </th>
              {showMetrics && metrics.filter(m => m.visible).map((metric) => {
                const metricColWidth = getWidth(metric.id, 150)
                return (
                  <th
                    key={metric.id}
                    onClick={() => handleSort(metric.id)}
                    title={`${metric.label}${metric.description ? `\n${metric.description}` : ''}\n\n${sortConfig?.key === metric.id ? `Ordenado ${sortConfig.direction === 'asc' ? 'menor→maior' : 'maior→menor'} — clique para inverter` : 'Clique para ordenar'}`}
                    className={`relative px-3 py-3 text-left text-xs font-medium uppercase tracking-normal leading-tight align-bottom cursor-pointer select-none hover:text-gray-700 dark:hover:text-gray-200 ${sortConfig?.key === metric.id ? 'text-brand-600 dark:text-brand-400 font-semibold' : 'text-gray-500 dark:text-gray-400'}`}
                    style={{ width: metricColWidth, minWidth: metricColWidth, maxWidth: metricColWidth }}
                  >
                    <span className="block line-clamp-2">{metric.label}</span>
                    <ColumnResizeHandle
                      onMouseDown={startResize(metric.id, metricColWidth)}
                      onDoubleClick={() => autoFit(metric.id, [
                        ...ads.map(a => formatMetricValue(metricValueOf(a, metric.id), metric.type, metric.id)),
                        metric.label
                      ])}
                      isResizing={resizingId === metric.id}
                    />
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
            {sortedAds.map((ad) => (
              <tr key={ad.id} className="group hover:bg-gray-50 dark:hover:bg-gray-700">
                <td className="md:sticky md:left-0 z-10 w-12 bg-white dark:bg-gray-800 group-hover:bg-gray-50 dark:group-hover:bg-gray-700 px-6 py-3">
                  <input
                    type="checkbox"
                    checked={selectedAds.has(ad.id)}
                    onChange={() => handleSelectAd(ad.id)}
                    className="rounded border-gray-300 text-brand-500 focus:ring-brand-500"
                  />
                </td>
                <td className="md:sticky md:left-12 z-10 w-24 bg-white dark:bg-gray-800 group-hover:bg-gray-50 dark:group-hover:bg-gray-700 px-6 py-3">
                  <StatusToggle
                    id={ad.id}
                    status={ad.status}
                    effectiveStatus={ad.effective_status}
                    onToggle={handleStatusToggle}
                    disabled={ad.status === 'ARCHIVED'}
                    size="md"
                  />
                </td>
                <td className="md:sticky md:left-[144px] z-10 bg-white dark:bg-gray-800 group-hover:bg-gray-50 dark:group-hover:bg-gray-700 md:shadow-[inset_-2px_0_0_0_rgba(100,116,139,0.25)] md:dark:shadow-[inset_-2px_0_0_0_rgba(148,163,184,0.3)] px-6 py-3" style={{ width: nameColWidth, minWidth: nameColWidth, maxWidth: nameColWidth }}>
                  <NameEditor
                    id={ad.id}
                    currentName={ad.name}
                    onUpdate={async (id, name) => {
                      const response = await fetch(`/api/meta-business/ads/${id}/name`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          name,
                          accountId: ad.account_id
                        })
                      })

                      const result = await response.json()

                      if (result.success) {
                        onNameUpdate('ads', id, name)
                      } else {
                        const error = new Error(result.error || 'Erro ao atualizar nome')
                        ;(error as any).error = result.error
                        throw error
                      }
                    }}
                  />
                </td>
                {showMetrics && metrics.filter(m => m.visible).map((metric) => {
                  const value = metricValueOf(ad, metric.id)
                  const formattedValue = formatMetricValue(value, metric.type, metric.id)
                  const metricColWidth = getWidth(metric.id, 150)
                  return (
                    <td key={metric.id} className="px-4 py-3 text-sm text-gray-900 dark:text-white whitespace-nowrap" style={{ width: metricColWidth, minWidth: metricColWidth, maxWidth: metricColWidth }}>
                      <MetricValue metricId={metric.id} value={value} formatted={formattedValue} formatMoney={formatCurrency} />
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td className="sticky bottom-0 z-20 md:left-0 w-12 bg-gray-200 dark:bg-black border-t-[3px] border-gray-400 dark:border-gray-400 px-6 py-3"></td>
              <td className="sticky bottom-0 z-20 md:left-12 w-24 bg-gray-200 dark:bg-black border-t-[3px] border-gray-400 dark:border-gray-400 px-6 py-3"></td>
              <td className="sticky bottom-0 z-20 md:left-[144px] bg-gray-200 dark:bg-black border-t-[3px] border-gray-400 dark:border-gray-400 md:shadow-[inset_-2px_0_0_0_rgba(100,116,139,0.25)] md:dark:shadow-[inset_-2px_0_0_0_rgba(148,163,184,0.3)] px-6 py-3 text-sm font-semibold text-gray-700 dark:text-gray-200 whitespace-nowrap" style={{ width: nameColWidth, minWidth: nameColWidth, maxWidth: nameColWidth }}>
                {ads.length} {ads.length === 1 ? 'ANÚNCIO' : 'ANÚNCIOS'}
              </td>
              {showMetrics && visibleMetrics.map((metric, index) => {
                const metricColWidth = getWidth(metric.id, 150)
                return (
                  <td key={metric.id} className="sticky bottom-0 z-10 bg-gray-200 dark:bg-black border-t-[3px] border-gray-400 dark:border-gray-400 px-4 py-3 text-sm font-semibold text-gray-900 dark:text-white whitespace-nowrap" style={{ width: metricColWidth, minWidth: metricColWidth, maxWidth: metricColWidth }}>
                    {metricTotals[index] === null ? '-' : <MetricValue metricId={metric.id} value={metricTotals[index]} formatted={formatMetricValue(metricTotals[index], metric.type, metric.id)} formatMoney={formatCurrency} />}
                  </td>
                )
              })}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  )
}
