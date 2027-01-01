'use client'

import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { motion } from 'framer-motion'
import { RefreshCw } from 'lucide-react'
import Sidebar from '@/components/layout/Sidebar'
import PageHeader from '@/components/layout/PageHeader'
import StatsCard from '@/components/dashboard/StatsCard'
import DateSelector, { DateRange } from '@/components/dashboard/DateSelector'
import Select from '@/components/ui/Select'
import BreakdownBarChart from '@/components/dashboard/BreakdownBarChart'
import HoursWithoutSalesChart, { HourlyFunnelRow } from '@/components/dashboard/HoursWithoutSalesChart'
import HourlySalesColumns from '@/components/dashboard/HourlySalesColumns'
import PerformanceFunnel from '@/components/dashboard/PerformanceFunnel'
import { useOrderBumps } from '@/hooks/useOrderBumps'
import { useApp } from '@/contexts/AppContext'
import { useCurrency, useCurrencyPeriod } from '@/contexts/CurrencyContext'
import CurrencySelector from '@/components/layout/CurrencySelector'
import { useDebounce } from '@/lib/debounce'
import {
  readLocalCache,
  writeLocalCache,
  LOCAL_CACHE_KEYS
} from '@/lib/local-storage-cache'
import toast from 'react-hot-toast'

interface BreakdownRow {
  label: string
  value: number
}

interface DashboardMetrics {
  // Métricas Financeiras — todas calculadas a partir de dados REAIS vindos da Meta (Graph/Marketing
  // API), nunca simuladas. "revenue" vem do campo conversion_values das campanhas (valor de compra
  // rastreado pelo Pixel/API de Conversões da Meta, o mesmo dado já exibido na coluna "Valor das
  // Conversões" da aba Campanhas) — ver seção 34 do doc do projeto. Não existe fonte de vendas fora
  // da Meta neste projeto (sem integração de checkout/pagamento), então isso é o dado real mais
  // próximo de "vendas" disponível hoje.
  totalSpend: number
  revenue: number
  roas: number | null
  profit: number
  roi: number | null
  margin: number | null
  averageTicket: number | null
  cpa: number | null
  epc: number | null

  // Métricas de Performance (funil: impressões → cliques no link → page view → IC → conversões).
  // totalClicks = todos os cliques (usado no EPC); o funil usa totalLinkClicks.
  totalImpressions: number
  totalClicks: number
  totalLinkClicks: number
  totalLandingPageViews: number
  totalCheckouts: number
  totalConversions: number
}

// Totais BRUTOS por moeda de conta (a Meta devolve cada conta na moeda dela). A conversão para a
// moeda de exibição (US$/R$) acontece só na hora de exibir (useMemo mais abaixo) — assim trocar a
// moeda não refaz nenhuma chamada à Meta, e cada conta é convertida ANTES de somar os totais.
interface RawTotals {
  totalSpend: number
  totalRevenue: number
  totalImpressions: number
  totalClicks: number
  totalLinkClicks: number
  totalLandingPageViews: number
  totalCheckouts: number
  totalConversions: number
}

const emptyTotals = (): RawTotals => ({
  totalSpend: 0,
  totalRevenue: 0,
  totalImpressions: 0,
  totalClicks: 0,
  totalLinkClicks: 0,
  totalLandingPageViews: 0,
  totalCheckouts: 0,
  totalConversions: 0
})

function deriveMetrics(
  rawByCurrency: Record<string, RawTotals>,
  convert: (value: number, currency: string) => number
): DashboardMetrics {
  let totalSpend = 0
  let revenue = 0
  let totalImpressions = 0
  let totalClicks = 0
  let totalLinkClicks = 0
  let totalLandingPageViews = 0
  let totalCheckouts = 0
  let totalConversions = 0
  for (const [currency, t] of Object.entries(rawByCurrency)) {
    totalSpend += convert(t.totalSpend, currency)
    revenue += convert(t.totalRevenue, currency)
    totalImpressions += t.totalImpressions
    totalClicks += t.totalClicks
    totalLinkClicks += t.totalLinkClicks
    totalLandingPageViews += t.totalLandingPageViews
    totalCheckouts += t.totalCheckouts
    totalConversions += t.totalConversions
  }
  // Métricas derivadas — todas calculadas em cima de totalSpend/revenue/totalConversions reais
  // (já na mesma moeda), sem nenhum multiplicador fixo (ver seção 34 do doc do projeto).
  const profit = revenue - totalSpend
  const roas = totalSpend > 0 ? revenue / totalSpend : null
  const roi = totalSpend > 0 ? (profit / totalSpend) * 100 : null
  const margin = revenue > 0 ? (profit / revenue) * 100 : null
  const averageTicket = totalConversions > 0 ? revenue / totalConversions : null
  // CPA (Custo por Aquisição) — quanto custou, em média, cada conversão. EPC (Earnings per Click /
  // Receita por Clique) — quanto cada clique gerou de receita em média.
  const cpa = totalConversions > 0 ? totalSpend / totalConversions : null
  const epc = totalClicks > 0 ? revenue / totalClicks : null
  return {
    totalSpend,
    revenue,
    roas,
    profit,
    roi,
    margin,
    averageTicket,
    cpa,
    epc,
    totalImpressions,
    totalClicks,
    totalLinkClicks,
    totalLandingPageViews,
    totalCheckouts,
    totalConversions
  }
}

// Receita por rótulo (país/hora/...) e por moeda de conta: { rótulo: { USD: 10, BRL: 5 } }.
type RawBreakdown = Record<string, Record<string, number>>
// `<dim>Spend` = GASTO da mesma dimensão (o breakdown `<dim>` guarda a receita).
type BreakdownKey =
  | 'country' | 'hour' | 'weekday' | 'platform' | 'placement' | 'age' | 'device'
  | 'gender'
  | 'countrySpend' | 'platformSpend' | 'placementSpend' | 'ageSpend' | 'deviceSpend' | 'genderSpend'
type RawBreakdowns = Record<BreakdownKey, RawBreakdown>
const emptyBreakdowns = (): RawBreakdowns => ({
  country: {},
  countrySpend: {},
  hour: {},
  weekday: {},
  platform: {},
  platformSpend: {},
  placement: {},
  placementSpend: {},
  age: {},
  ageSpend: {},
  device: {},
  deviceSpend: {},
  gender: {},
  genderSpend: {}
})

function deriveBreakdown(
  raw: RawBreakdown,
  convert: (value: number, currency: string) => number,
  sorter: (a: BreakdownRow, b: BreakdownRow) => number
): BreakdownRow[] {
  return Object.entries(raw)
    .map(([label, byCurrency]) => ({
      label,
      value: Object.entries(byCurrency).reduce((sum, [currency, v]) => sum + convert(v, currency), 0)
    }))
    .sort(sorter)
}

const byValueDesc = (a: BreakdownRow, b: BreakdownRow) => b.value - a.value
const WEEKDAY_ORDER = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const AGE_ORDER = ['13-17', '18-24', '25-34', '35-44', '45-54', '55-64', '65+']

type RawHourlyRow = HourlyFunnelRow & { currency: string }

export default function DashboardPage() {
  const { accounts, isLoading: accountsLoading, refreshAccounts } = useApp()
  const [rawTotals, setRawTotals] = useState<Record<string, RawTotals>>({})
  
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false)
  // Período de data COMPARTILHADO com a tela Meta Business (lib/local-storage-cache.ts) —
  // selecionar um período aqui também vale lá, e vice-versa. Sem nada salvo ainda, abre com
  // "Hoje" (padrão pedido pelo usuário — ver seção 12 do doc do projeto), em vez de "Últimos 30
  // dias" — período mais pesado, que junto com a busca eager abaixo contribuía mais pro rate
  // limit da Meta.
  const sharedDateFilter = useState(() =>
    readLocalCache<{ datePreset: string; customRange?: DateRange }>(LOCAL_CACHE_KEYS.sharedDateFilter)
  )[0]
  const [datePreset, setDatePreset] = useState(() => sharedDateFilter?.data.datePreset || 'today')
  const [customRange, setCustomRange] = useState<DateRange | undefined>(() =>
    sharedDateFilter?.data.datePreset ? sharedDateFilter.data.customRange : undefined
  )

  // Moeda de exibição (US$/R$). Os totais/breakdowns/horas são guardados na moeda de cada conta e
  // convertidos aqui, na exibição (ver contexts/CurrencyContext.tsx).
  const { convertMoney, formatMoney: formatCurrency } = useCurrency()
  useCurrencyPeriod(datePreset, customRange)
  // Order bumps (Greenn) — cards em Indicadores Derivados; só aparecem com as notificações de venda liberadas.
  const orderBumps = useOrderBumps(datePreset, customRange)

  // Filtro por Conta de Anúncio — mesmo campo e mesmas opções ("Todas as Contas" + uma por
  // conta) usados no Meta Ads, pra padronizar. Vazio = agrega todas as contas habilitadas
  // (comportamento de antes, quando esse filtro não existia).
  const [selectedAccountId, setSelectedAccountId] = useState<string>('')

  // Vendas por País/Hora/Dia da Semana — breakdowns nativos da Insights API do Meta (ver
  // lib/facebook-batch-api.ts:createAccountInsightsBreakdownBatch). O valor exibido é
  // conversion_values (receita atribuída), a mesma métrica usada em "Vendas (Receita)" acima,
  // só que segmentada por dimensão.
  // Plataforma (Facebook/Instagram/Audience Network/Messenger), Posicionamento (Feed/Stories/
  // Reels/etc.) e Idade — mesmos breakdowns nativos, mesma rota (/insights-breakdown já retorna
  // os 6 num único fetch por conta).
  // Mobile vs. Desktop — device_platform, único breakdown de dispositivo que a Meta suporta
  // sozinho (impression_device precisaria combinar com publisher_platform, mas o pedido aqui foi
  // especificamente a visão simples Mobile/Desktop).
  const [rawBreakdowns, setRawBreakdowns] = useState<RawBreakdowns>(emptyBreakdowns)
  const [breakdownsLoading, setBreakdownsLoading] = useState<boolean>(false)
  // "Horas sem Venda": gasto/vendas/receita por dia e por hora, já em horário de Brasília (ver
  // /api/meta-business/hourly-funnel e components/dashboard/HoursWithoutSalesChart.tsx).
  const [rawHourlyRows, setRawHourlyRows] = useState<RawHourlyRow[]>([])
  const [hourlyLoading, setHourlyLoading] = useState<boolean>(false)
  const [hourlyFlags, setHourlyFlags] = useState<{ timezoneWarning: boolean; incomplete: boolean }>({
    timezoneWarning: false,
    incomplete: false
  })

  const metrics = useMemo(() => deriveMetrics(rawTotals, convertMoney), [rawTotals, convertMoney])
  // Receita (`value`) + gasto (`cost`) por rótulo, cada conta convertida pela sua moeda antes de somar.
  // Rótulo que gastou e não vendeu (receita 0) continua na lista — é o mais útil de enxergar.
  const withCost = (
    revenueRaw: RawBreakdown,
    spendRaw: RawBreakdown,
    sorter: (a: BreakdownRow & { cost: number }, b: BreakdownRow & { cost: number }) => number
  ) => {
    const revenue = new Map(deriveBreakdown(revenueRaw, convertMoney, byValueDesc).map((r) => [r.label, r.value]))
    const cost = new Map(deriveBreakdown(spendRaw, convertMoney, byValueDesc).map((r) => [r.label, r.value]))
    const labels = new Set([...Array.from(revenue.keys()), ...Array.from(cost.keys())])
    return Array.from(labels)
      .map((label) => ({ label, value: revenue.get(label) || 0, cost: cost.get(label) || 0 }))
      .sort(sorter)
  }
  const byRevenueThenCost = (a: { value: number; cost: number }, b: { value: number; cost: number }) =>
    b.value - a.value || b.cost - a.cost
  const countryBreakdown = useMemo(
    () => withCost(rawBreakdowns.country, rawBreakdowns.countrySpend, byRevenueThenCost),
    [rawBreakdowns, convertMoney]
  )
  const weekdayBreakdown = useMemo(
    () => deriveBreakdown(rawBreakdowns.weekday, convertMoney, (a, b) => WEEKDAY_ORDER.indexOf(a.label) - WEEKDAY_ORDER.indexOf(b.label)),
    [rawBreakdowns, convertMoney]
  )
  const platformBreakdown = useMemo(
    () => withCost(rawBreakdowns.platform, rawBreakdowns.platformSpend, byRevenueThenCost),
    [rawBreakdowns, convertMoney]
  )
  const placementBreakdown = useMemo(
    () => withCost(rawBreakdowns.placement, rawBreakdowns.placementSpend, byRevenueThenCost),
    [rawBreakdowns, convertMoney]
  )
  // Idade ordena pela própria faixa (18-24, 25-34, ...) em vez de por valor, senão a leitura de
  // "qual faixa cresce/qual cai" fica difícil ao trocar o período.
  // Receita (`value`) e gasto (`cost`) por faixa, cada conta convertida pela sua moeda antes de somar.
  // Uma faixa que gastou e não vendeu (receita 0) continua na lista — é justamente a mais útil.
  const ageBreakdown = useMemo(
    () => withCost(
      rawBreakdowns.age,
      rawBreakdowns.ageSpend,
      (a, b) => AGE_ORDER.indexOf(a.label) - AGE_ORDER.indexOf(b.label)
    ),
    [rawBreakdowns, convertMoney]
  )
  const genderBreakdown = useMemo(
    () => withCost(rawBreakdowns.gender, rawBreakdowns.genderSpend, byRevenueThenCost),
    [rawBreakdowns, convertMoney]
  )
  const deviceBreakdown = useMemo(
    () => withCost(rawBreakdowns.device, rawBreakdowns.deviceSpend, byRevenueThenCost),
    [rawBreakdowns, convertMoney]
  )
  // Horas sem Venda: converte gasto/receita de cada conta ANTES de somar por (dia, hora).
  const hourlyRows = useMemo(() => {
    const merged = new Map<string, HourlyFunnelRow>()
    for (const row of rawHourlyRows) {
      const { currency, ...base } = row
      const converted: HourlyFunnelRow = {
        ...base,
        spend: convertMoney(base.spend, currency),
        conversionValues: convertMoney(base.conversionValues, currency)
      }
      const key = `${converted.date}|${converted.hour}`
      const existing = merged.get(key)
      if (existing) {
        existing.spend += converted.spend
        existing.conversions += converted.conversions
        existing.conversionValues += converted.conversionValues
        existing.checkouts = (existing.checkouts || 0) + (converted.checkouts || 0)
      } else {
        merged.set(key, converted)
      }
    }
    return Array.from(merged.values())
  }, [rawHourlyRows, convertMoney])

  // Análise de UM dia (Hoje, Ontem ou data única): habilita o ROI acumulado do dia.
  const singleDay = datePreset === 'today' || datePreset === 'yesterday' || (datePreset === 'custom' && !!customRange && customRange.since === customRange.until)

  const fetchDashboardData = useCallback(async () => {
    try {
      setIsRefreshing(true)
      // Não filtra mais por account_status (status real da conta perante a Meta, ex.: "Restrita")
      // — só o toggle habilitar/desabilitar de Integrações (sync_enabled) decide quais contas
      // entram aqui, e isso já foi aplicado no AppContext (enabledOnly=true). Ver mesmo ajuste em
      // app/meta-business/page.tsx. Além disso, se o usuário escolheu uma conta específica no
      // filtro "Conta de Anúncio", as métricas passam a considerar só ela.
      const activeAccounts = selectedAccountId
        ? accounts.filter((account) => account.id === selectedAccountId)
        : accounts

      if (activeAccounts.length === 0) {
        toast.error('Nenhuma conta habilitada encontrada')
        return
      }

      // Buscar dados de todas as contas ativas
      const totalsByCurrency: Record<string, RawTotals> = {}

      for (const account of activeAccounts) {
        const currency = (account.currency || 'USD').toUpperCase()
        if (!totalsByCurrency[currency]) totalsByCurrency[currency] = emptyTotals()
        const totals = totalsByCurrency[currency]
        try {
          // Buscar campanhas
          const campaignsResponse = await fetch(`/api/meta-business/campaigns?accountId=${account.id}&datePreset=${datePreset}${customRange ? `&since=${customRange.since}&until=${customRange.until}` : ''}`, {
            credentials: 'include'
          })
          
          if (campaignsResponse.ok) {
            const campaignsData = await campaignsResponse.json()
            const campaigns = campaignsData.campaigns || []
            
            // Somar métricas — tudo dado real vindo da Meta, nada calculado/estimado aqui.
            // "conversion_values" é o valor de compra que o Pixel/API de Conversões da Meta atribuiu
            // àquela campanha (mesmo campo já exibido em "Valor das Conversões" na aba Campanhas).
            campaigns.forEach((campaign: any) => {
              totals.totalSpend += campaign.spend || 0
              totals.totalRevenue += campaign.conversion_values || 0
              totals.totalImpressions += campaign.impressions || 0
              totals.totalClicks += campaign.clicks || 0
              totals.totalLinkClicks += campaign.inline_link_clicks || 0
              totals.totalLandingPageViews += campaign.landing_page_view || 0
              totals.totalCheckouts += campaign.initiate_checkout || 0
              totals.totalConversions += campaign.conversions || 0
            })
          }
        } catch (error) {
          console.error(`Error fetching data for account ${account.id}:`, error)
        }
      }

      setRawTotals(totalsByCurrency)
      
    } catch (error) {
      console.error('Error fetching dashboard data:', error)
      toast.error('Erro ao carregar dados do dashboard')
    } finally {
      setIsRefreshing(false)
    }
  }, [accounts, datePreset, customRange, selectedAccountId])

  // Busca os 3 breakdowns nativos (País/Hora/Dia da Semana) em paralelo por conta — cada conta
  // já é 1 única chamada de batch da Meta (3 sub-requisições numa só requisição HTTP, ver a rota),
  // então N contas = N chamadas extras, não N×3. Mescla os resultados de todas as contas ativas
  // somando por rótulo (país/hora/dia), igual ao que fetchDashboardData já faz para os totais.
  const fetchBreakdownData = useCallback(async () => {
    const activeAccounts = selectedAccountId
      ? accounts.filter((account) => account.id === selectedAccountId)
      : accounts

    if (activeAccounts.length === 0) {
      setRawBreakdowns(emptyBreakdowns())
      return
    }

    setBreakdownsLoading(true)
    try {
      const acc = emptyBreakdowns()
      const addTo = (dim: BreakdownKey, rows: any[] | undefined, currency: string, field: 'conversionValues' | 'spend' = 'conversionValues') => {
        for (const row of rows || []) {
          const bucket = (acc[dim][row.label] ||= {})
          bucket[currency] = (bucket[currency] || 0) + (row[field] || 0)
        }
      }

      await Promise.all(
        activeAccounts.map(async (account) => {
          try {
            const response = await fetch(
              `/api/meta-business/insights-breakdown?accountId=${account.id}&datePreset=${datePreset}${customRange ? `&since=${customRange.since}&until=${customRange.until}` : ''}`,
              { credentials: 'include' }
            )
            if (!response.ok) return
            const data = await response.json()
            const currency = (account.currency || 'USD').toUpperCase()
            addTo('country', data.country, currency)
            addTo('countrySpend', data.country, currency, 'spend')
            addTo('hour', data.hour, currency)
            addTo('weekday', data.weekday, currency)
            addTo('platform', data.platform, currency)
            addTo('platformSpend', data.platform, currency, 'spend')
            addTo('placement', data.placement, currency)
            addTo('placementSpend', data.placement, currency, 'spend')
            addTo('age', data.age, currency)
            addTo('ageSpend', data.age, currency, 'spend')
            addTo('device', data.device, currency)
            addTo('deviceSpend', data.device, currency, 'spend')
            addTo('gender', data.gender, currency)
            addTo('genderSpend', data.gender, currency, 'spend')
          } catch (error) {
            console.error(`Error fetching breakdowns for account ${account.id}:`, error)
          }
        })
      )

      setRawBreakdowns(acc)
    } finally {
      setBreakdownsLoading(false)
    }
  }, [accounts, datePreset, customRange, selectedAccountId])

  // Busca os dados do gráfico "Horas sem Venda" — 1 chamada de batch por conta (2 sub-requisições:
  // fuso da conta + insights por dia/hora). Soma as contas ativas por (dia, hora); a rota já
  // converte cada conta para horário de Brasília, então contas em fusos diferentes não misturam.
  const fetchHourlyData = useCallback(async () => {
    const activeAccounts = selectedAccountId
      ? accounts.filter((account) => account.id === selectedAccountId)
      : accounts

    if (activeAccounts.length === 0) {
      setRawHourlyRows([])
      return
    }

    setHourlyLoading(true)
    try {
      const merged = new Map<string, RawHourlyRow>()
      let timezoneWarning = false
      let incomplete = false

      await Promise.all(
        activeAccounts.map(async (account) => {
          try {
            const response = await fetch(
              `/api/meta-business/hourly-funnel?accountId=${account.id}&datePreset=${datePreset}${customRange ? `&since=${customRange.since}&until=${customRange.until}` : ''}`,
              { credentials: 'include' }
            )
            const data = await response.json().catch(() => null)
            if (!data) {
              incomplete = true
              return
            }
            if (data.rateLimited || data.truncated) incomplete = true
            if (!Array.isArray(data.rows)) {
              incomplete = true
              return
            }
            if (data.rows.length > 0 && !data.timezone) timezoneWarning = true
            // Soma só linhas da MESMA moeda aqui; a conversão para a moeda de exibição e a soma
            // entre moedas diferentes acontecem em `hourlyRows` (useMemo), na exibição.
            const currency = (account.currency || 'USD').toUpperCase()
            for (const row of data.rows as HourlyFunnelRow[]) {
              const key = `${currency}|${row.date}|${row.hour}`
              const existing = merged.get(key)
              if (existing) {
                existing.spend += row.spend
                existing.conversions += row.conversions
                existing.conversionValues += row.conversionValues
                existing.checkouts = (existing.checkouts || 0) + (row.checkouts || 0)
              } else {
                merged.set(key, { ...row, currency })
              }
            }
          } catch (error) {
            incomplete = true
            console.error(`Error fetching hourly data for account ${account.id}:`, error)
          }
        })
      )

      setRawHourlyRows(Array.from(merged.values()))
      setHourlyFlags({ timezoneWarning, incomplete })
    } finally {
      setHourlyLoading(false)
    }
  }, [accounts, datePreset, customRange, selectedAccountId])

  // Ref para evitar dependências desnecessárias
  const fetchDashboardDataRef = useRef(fetchDashboardData)
  fetchDashboardDataRef.current = fetchDashboardData

  const fetchBreakdownDataRef = useRef(fetchBreakdownData)
  fetchBreakdownDataRef.current = fetchBreakdownData

  const fetchHourlyDataRef = useRef(fetchHourlyData)
  fetchHourlyDataRef.current = fetchHourlyData

  // Debounce da função fetchDashboardData para evitar múltiplos refreshs
  const debouncedFetchDashboardData = useDebounce('dashboard-fetch', fetchDashboardData, 3000)
  const debouncedFetchBreakdownData = useDebounce('dashboard-fetch-breakdowns', fetchBreakdownData, 3000)
  const debouncedFetchHourlyData = useDebounce('dashboard-fetch-hourly', fetchHourlyData, 3000)

  useEffect(() => {
    if (accounts.length > 0) {
      // Usar ref para evitar dependência circular
      fetchDashboardDataRef.current()
      // O gráfico "Horas sem Venda" espera os breakdowns terminarem para não somar mais uma
      // rajada de chamadas à Meta no mesmo instante (limite de requisições já é um ponto sensível).
      void Promise.resolve(fetchBreakdownDataRef.current()).then(() => fetchHourlyDataRef.current())
      return
    }
    setRawHourlyRows([])
    setRawBreakdowns(emptyBreakdowns())
    // Nenhuma conta conectada (ex.: usuário removeu todos os perfis em Integrações) — zera as
    // métricas em vez de deixar os últimos valores buscados nesta mesma sessão presos na tela.
    // Mesmo bug de interferência já corrigido na tela Meta Business (ver seção 41 do doc do
    // projeto), aplicado aqui por consistência.
    setRawTotals({})
  }, [accounts, datePreset, customRange, selectedAccountId])

  const handleRefresh = useDebounce('dashboard-refresh', async () => {
    await refreshAccounts()
    await Promise.all([debouncedFetchDashboardData(), debouncedFetchBreakdownData(), debouncedFetchHourlyData()])
    toast.success('Dados atualizados!')
  }, 2000)

  const handleDatePresetChange = (preset: string) => {
    setDatePreset(preset)
    if (preset !== 'custom') {
      setCustomRange(undefined)
      writeLocalCache(LOCAL_CACHE_KEYS.sharedDateFilter, { datePreset: preset, customRange: undefined })
    }
  }

  const handleCustomRangeChange = (range: DateRange) => {
    setCustomRange(range)
    writeLocalCache(LOCAL_CACHE_KEYS.sharedDateFilter, { datePreset: 'custom', customRange: range })
  }

  // Sincroniza o período de data em tempo real quando ele é alterado em OUTRA aba/tela
  // (ex.: Meta Business) — o evento 'storage' só dispara nas abas que NÃO fizeram a escrita.
  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== LOCAL_CACHE_KEYS.sharedDateFilter || !event.newValue) return
      try {
        const parsed = JSON.parse(event.newValue) as { data: { datePreset: string; customRange?: DateRange } }
        setDatePreset(parsed.data.datePreset)
        setCustomRange(parsed.data.customRange)
      } catch (error) {
        console.warn('⚠️ Falha ao ler período de data compartilhado:', error)
      }
    }
    window.addEventListener('storage', handleStorage)
    return () => window.removeEventListener('storage', handleStorage)
  }, [])

  const formatPercentage = (value: number | null) => {
    if (value === null) return 'N/A'
    return `${value.toFixed(1)}%`
  }

  if (accountsLoading) {
    return (
      <div className="flex h-screen bg-gray-50 dark:bg-gray-900">
        <Sidebar />
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center">
            <RefreshCw className="w-8 h-8 animate-spin text-brand-600 mx-auto mb-4" />
            <p className="text-gray-600 dark:text-gray-400">Carregando dashboard...</p>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-screen bg-gray-50 dark:bg-gray-900">
      <Sidebar />

      <div className="flex-1 flex flex-col overflow-hidden">
        <main className="flex-1 overflow-y-auto pt-3 px-4 md:px-6 pb-6">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
            className="space-y-8"
          >
            {/* PageHeader e o card de filtros logo abaixo ficam com um espaçamento próprio bem
                mais justo (space-y-3) do que o space-y-8 usado entre as demais seções da página
                — são duas peças do mesmo "cabeçalho" da tela (identidade + filtros), não duas
                seções de conteúdo distintas, então não faz sentido a mesma folga generosa usada
                para separar Resumo/Gráficos/etc. */}
            <div className="space-y-3">
              <PageHeader title="Dashboard Financeiro" />

              {/* Filtros + Atualizar — mesmo padrão de card e mesmos rótulos/ordem usados no
                  Meta Ads (Conta de Anúncio, Data), pra ficar consistente entre as duas telas. As
                  ferramentas de dados ficam junto do conteúdo que afetam, não no cabeçalho da
                  página (ver PageHeader), seguindo a referência da UTMify. */}
              <div className="bg-white dark:bg-gray-800 rounded-lg p-3 border border-gray-200 dark:border-gray-700 flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-gray-500 dark:text-gray-400">
                    Conta de Anúncio
                  </label>
                  <Select
                    value={selectedAccountId}
                    onChange={setSelectedAccountId}
                    options={[
                      { value: '', label: 'Todas as Contas' },
                      ...accounts.map((account) => ({ value: account.id, label: account.name }))
                    ]}
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-gray-500 dark:text-gray-400">
                    Data
                  </label>
                  <DateSelector
                    datePreset={datePreset}
                    customRange={customRange}
                    onDatePresetChange={handleDatePresetChange}
                    onCustomRangeChange={handleCustomRangeChange}
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-gray-500 dark:text-gray-400">
                    Moeda
                  </label>
                  <CurrencySelector />
                </div>
              </div>

              <button
                onClick={handleRefresh}
                disabled={isRefreshing}
                className="btn-primary flex items-center space-x-2 px-3 py-1.5"
              >
                <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
                <span>Atualizar</span>
              </button>
              </div>
            </div>

            {/* Resumo — KPIs principais: o que eu preciso saber primeiro */}
            <section>
              <h2 className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-3">
                Resumo
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <StatsCard
                  title="Gastos com Anúncios"
                  value={formatCurrency(metrics.totalSpend)}
                  trend={metrics.totalSpend > 0 ? 'up' : 'neutral'}
                />
                <StatsCard
                  title="Vendas (Receita)"
                  value={formatCurrency(metrics.revenue)}
                  trend={metrics.revenue > 0 ? 'up' : 'neutral'}
                />
                <StatsCard
                  title="ROAS"
                  value={formatPercentage(metrics.roas)}
                  trend={metrics.roas && metrics.roas > 3 ? 'up' : 'neutral'}
                />
                <StatsCard
                  title="Lucro"
                  value={formatCurrency(metrics.profit)}
                  trend={metrics.profit > 0 ? 'up' : 'down'}
                />
              </div>
            </section>

            {/* Indicadores derivados — peso visual menor que o Resumo acima */}
            <section>
              <h2 className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-3">
                Indicadores Derivados
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <StatsCard
                  title="ROI"
                  value={formatPercentage(metrics.roi)}
                  size="secondary"
                  trend={metrics.roi && metrics.roi > 0 ? 'up' : 'down'}
                />
                <StatsCard
                  title="Margem"
                  value={formatPercentage(metrics.margin)}
                  size="secondary"
                  trend={metrics.margin && metrics.margin > 20 ? 'up' : 'neutral'}
                />
                <StatsCard
                  title="Conversões (Vendas)"
                  value={metrics.totalConversions.toLocaleString()}
                  size="secondary"
                  trend={metrics.totalConversions > 0 ? 'up' : 'neutral'}
                />
                <StatsCard
                  title="Ticket Médio"
                  value={metrics.averageTicket !== null ? formatCurrency(metrics.averageTicket) : 'N/A'}
                  size="secondary"
                  trend="neutral"
                />
                <StatsCard
                  title="CPA"
                  value={metrics.cpa !== null ? formatCurrency(metrics.cpa) : 'N/A'}
                  size="secondary"
                  trend="neutral"
                />
                <StatsCard
                  title="EPC"
                  value={metrics.epc !== null ? formatCurrency(metrics.epc) : 'N/A'}
                  size="secondary"
                  trend="neutral"
                />
                {orderBumps.allowed && (
                  <>
                    <StatsCard
                      title="Order Bumps"
                      value={orderBumps.summary ? orderBumps.summary.bumps.toLocaleString('pt-BR') : '—'}
                      description={
                        orderBumps.summary
                          ? `Aceitação ${orderBumps.summary.rate === null ? '—' : `${orderBumps.summary.rate.toFixed(1).replace('.', ',')}%`} (${orderBumps.summary.bumps} em ${orderBumps.summary.mainSales} vendas)`
                          : undefined
                      }
                      size="secondary"
                      trend={orderBumps.summary && orderBumps.summary.bumps > 0 ? 'up' : 'neutral'}
                    />
                    <StatsCard
                      title="Receita de Order Bumps"
                      value={orderBumps.summary ? formatCurrency(orderBumps.summary.revenue) : '—'}
                      description={
                        orderBumps.summary
                          ? `Comissão líquida · ${orderBumps.summary.share === null ? '—' : `${orderBumps.summary.share.toFixed(1).replace('.', ',')}%`} do total`
                          : undefined
                      }
                      size="secondary"
                      trend="neutral"
                    />
                    <StatsCard
                      title="Upsells"
                      value={orderBumps.summary ? orderBumps.summary.upsells.toLocaleString('pt-BR') : '—'}
                      description={
                        orderBumps.summary
                          ? `Aceitação ${orderBumps.summary.upsellRate === null ? '—' : `${orderBumps.summary.upsellRate.toFixed(1).replace('.', ',')}%`} (${orderBumps.summary.upsells} em ${orderBumps.summary.upsellBase} vendas)`
                          : undefined
                      }
                      size="secondary"
                      trend={orderBumps.summary && orderBumps.summary.upsells > 0 ? 'up' : 'neutral'}
                    />
                    <StatsCard
                      title="Receita de Upsells"
                      value={orderBumps.summary ? formatCurrency(orderBumps.summary.upsellRevenue) : '—'}
                      description={
                        orderBumps.summary
                          ? `Comissão líquida · ${orderBumps.summary.upsellShare === null ? '—' : `${orderBumps.summary.upsellShare.toFixed(1).replace('.', ',')}%`} do total`
                          : undefined
                      }
                      size="secondary"
                      trend="neutral"
                    />
                  </>
                )}
              </div>
            </section>

            {/* Vendas por Dimensão — breakdowns nativos da Meta Insights API (país/hora/dia da
                semana), mostrando onde a receita atribuída (conversion_values) se concentra.
                Ver lib/facebook-batch-api.ts:createAccountInsightsBreakdownBatch. */}
            <section>
              <h2 className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-3">
                Vendas por Dimensão
              </h2>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="card p-4">
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-3">País</h3>
                  {breakdownsLoading ? (
                    <div className="flex items-center justify-center h-32">
                      <RefreshCw className="w-5 h-5 animate-spin text-gray-400" />
                    </div>
                  ) : (
                    <BreakdownBarChart data={countryBreakdown} valueFormatter={formatCurrency} maxItems={6} />
                  )}
                </div>
                <div className="card p-4">
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-3">Vendas por Dia da Semana</h3>
                  {breakdownsLoading ? (
                    <div className="flex items-center justify-center h-32">
                      <RefreshCw className="w-5 h-5 animate-spin text-gray-400" />
                    </div>
                  ) : (
                    <BreakdownBarChart data={weekdayBreakdown} valueFormatter={formatCurrency} />
                  )}
                </div>
                <div className="card p-4">
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-3">Plataforma</h3>
                  {breakdownsLoading ? (
                    <div className="flex items-center justify-center h-32">
                      <RefreshCw className="w-5 h-5 animate-spin text-gray-400" />
                    </div>
                  ) : (
                    <BreakdownBarChart data={platformBreakdown} valueFormatter={formatCurrency} />
                  )}
                </div>
                <div className="card p-4">
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-3">Posicionamento</h3>
                  {breakdownsLoading ? (
                    <div className="flex items-center justify-center h-32">
                      <RefreshCw className="w-5 h-5 animate-spin text-gray-400" />
                    </div>
                  ) : (
                    <BreakdownBarChart data={placementBreakdown} valueFormatter={formatCurrency} maxItems={6} />
                  )}
                </div>
                <div className="card p-4">
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-3">Idade</h3>
                  {breakdownsLoading ? (
                    <div className="flex items-center justify-center h-32">
                      <RefreshCw className="w-5 h-5 animate-spin text-gray-400" />
                    </div>
                  ) : (
                    <BreakdownBarChart data={ageBreakdown} valueFormatter={formatCurrency} costLabel="Gasto" valueLabel="Receita" />
                  )}
                </div>
                <div className="card p-4">
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-3">Gênero</h3>
                  {breakdownsLoading ? (
                    <div className="flex items-center justify-center h-32">
                      <RefreshCw className="w-5 h-5 animate-spin text-gray-400" />
                    </div>
                  ) : (
                    <BreakdownBarChart data={genderBreakdown} valueFormatter={formatCurrency} costLabel="Gasto" valueLabel="Receita" />
                  )}
                </div>
                <div className="card p-4">
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-3">Dispositivo</h3>
                  {breakdownsLoading ? (
                    <div className="flex items-center justify-center h-32">
                      <RefreshCw className="w-5 h-5 animate-spin text-gray-400" />
                    </div>
                  ) : (
                    <BreakdownBarChart data={deviceBreakdown} valueFormatter={formatCurrency} />
                  )}
                </div>
              </div>
            </section>

            {/* Horas sem Venda — em quais horários (Brasília) o gasto não vira venda. Os totais de
                gasto/receita/ROI já estão nos cards do topo; aqui só o que é novo. */}
            <section>
              <h2 className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-3">
                Horas sem Venda
              </h2>
              <div className="card p-4">
                <HoursWithoutSalesChart
                  view="stats"
                  rows={hourlyRows}
                  loading={hourlyLoading}
                  valueFormatter={formatCurrency}
                  singleDay={singleDay}
                  timezoneWarning={hourlyFlags.timezoneWarning}
                  incomplete={hourlyFlags.incomplete}
                />
              </div>
            </section>

            {/* Vendas por Hora (24 colunas, horário de Brasília) ao lado do ROI acumulado do dia, cada um
                na sua seção/card. O ROI só existe em análise de um dia; nos demais períodos a Vendas
                por Hora ocupa a largura toda. */}
            <div className={`grid grid-cols-1 gap-6 ${singleDay ? 'lg:grid-cols-2' : ''}`}>
              <section>
                <h2 className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-3">
                  Vendas por Hora
                </h2>
                <div className="card p-4">
                  <HourlySalesColumns
                    rows={hourlyRows}
                    loading={hourlyLoading}
                    valueFormatter={formatCurrency}
                    incomplete={hourlyFlags.incomplete}
                  />
                </div>
              </section>
              {singleDay && (
                <section>
                  <h2 className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-3">
                    ROI acumulado do dia
                  </h2>
                  <div className="card p-4">
                    <HoursWithoutSalesChart
                      view="roi"
                      rows={hourlyRows}
                      loading={hourlyLoading}
                      valueFormatter={formatCurrency}
                      singleDay={singleDay}
                    />
                  </div>
                </section>
              )}
            </div>

            {/* Operação — funil de performance (impressões → cliques → page view → IC → conversões) */}
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="card p-6">
                <h2 className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-4">
                  Funil
                </h2>
                <PerformanceFunnel
                  impressions={metrics.totalImpressions}
                  linkClicks={metrics.totalLinkClicks}
                  pageViews={metrics.totalLandingPageViews}
                  checkouts={metrics.totalCheckouts}
                  conversions={metrics.totalConversions}
                  spend={metrics.totalSpend}
                  valueFormatter={formatCurrency}
                />
              </div>
            </section>
          </motion.div>
        </main>
      </div>
    </div>
  )
}
