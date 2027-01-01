'use client'

import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { motion } from 'framer-motion'
import {
  TrendingUp,
  RefreshCw,
  Settings,
  Clock,
  Play,
  Pause,
  Archive,
  Layers,
  Megaphone,
  X
} from 'lucide-react'
import { DEFAULT_METRIC_IDS, buildMetricsFromIds, MetricConfig } from '@/lib/metrics-config'
import { useColumnPreferences } from '@/hooks/useColumnPreferences'
import AccountsIcon from '@/components/meta-business/icons/AccountsIcon'
import CampaignsIcon from '@/components/meta-business/icons/CampaignsIcon'
import AdSetsIcon from '@/components/meta-business/icons/AdSetsIcon'
import AdsIcon from '@/components/meta-business/icons/AdsIcon'
import Sidebar from '@/components/layout/Sidebar'
import PageHeader from '@/components/layout/PageHeader'
import DateSelector, { DateRange } from '@/components/dashboard/DateSelector'
import Select from '@/components/ui/Select'
import MultiSelect from '@/components/ui/MultiSelect'
import AccountsTable from '@/components/meta-business/AccountsTable'
import CampaignsTable from '@/components/meta-business/CampaignsTable'
import { useSalesAttribution } from '@/hooks/useSalesAttribution'
import AdSetsTable from '@/components/meta-business/AdSetsTable'
import AdsTable from '@/components/meta-business/AdsTable'
import MetaBusinessMetricsSelector from '@/components/meta-business/MetricsSelector'
import BulkActionsMenu from '@/components/meta-business/BulkActionsMenu'
import CampaignActivationsModal, { useActivationAccess } from '@/components/meta-business/CampaignActivations'
import { BID_AMOUNT_STRATEGIES } from '@/lib/bid-strategies'
import { 
  MetaAccount,
  MetaCampaign, 
  MetaAdSet, 
  MetaAd, 
  MetaBusinessStats
} from '@/lib/types'
import { useApp } from '@/contexts/AppContext'
import { useCurrency, useCurrencyPeriod } from '@/contexts/CurrencyContext'
import CurrencySelector from '@/components/layout/CurrencySelector'
import type { ChangeSnapshot } from '@/components/meta-business/LastUpdatesCell'
import { useDebounce } from '@/lib/debounce'
import {
  readLocalCache,
  writeLocalCache,
  LOCAL_CACHE_KEYS
} from '@/lib/local-storage-cache'
import toast from 'react-hot-toast'

interface MetaBusinessCachedData {
  accounts: MetaAccount[]
  campaigns: MetaCampaign[]
  adSets: MetaAdSet[]
  ads: MetaAd[]
  stats: MetaBusinessStats
  datePreset: string
  customRange?: DateRange
}

// Decide o que aplicar no estado local depois de uma busca: se essa busca foi bloqueada por
// rate limit (ver lib/meta-rate-limit.ts no servidor) E já existe algo no estado local, mantém o
// que já está na tela em vez do fallback do servidor (que pode ser mais velho que o estado atual —
// seja de uma busca anterior bem-sucedida, seja de uma atualização otimista recente feita por uma
// ação de escrita). O fallback do servidor só é aceito quando não há nada melhor localmente ainda
// (primeiro carregamento da sessão, sem cache nenhum).
// Os ids de conta chegam com e sem o prefixo "act_" dependendo da origem (Supabase vs. Graph API).
const normalizeAccountId = (id: string | undefined | null) => (id || '').replace(/^act_/, '')

function resolveFetchedItems<T>(current: T[], result: { items: T[]; rateLimitedUntil: number | null }): T[] {
  if (result.rateLimitedUntil && current.length > 0) {
    return current
  }
  return result.items
}

// Versão por conta de resolveFetchedItems: a busca pode cobrir só ALGUMAS contas (as que ainda não
// foram carregadas no período atual), então o resultado SUBSTITUI só os itens daquelas contas e
// mantém os das outras já carregadas — é isso que faz trocar de conta no filtro reaproveitar o que
// já foi buscado em vez de apagar tudo e exigir "Atualizar" de novo.
function mergeFetchedByAccount<T>(
  current: T[],
  result: { items: T[]; rateLimitedUntil: number | null; fetchedIds: string[] },
  accountOf: (item: T) => string | undefined
): T[] {
  if (result.rateLimitedUntil && current.length > 0) return current
  const fetched = new Set(result.fetchedIds.map(normalizeAccountId))
  return [...current.filter((item) => !fetched.has(normalizeAccountId(accountOf(item)))), ...result.items]
}

export default function MetaBusinessPage() {
  const { accounts: facebookAccounts, isLoading: accountsLoading, isFresh: accountsFresh, refreshAccounts } = useApp()
  // Hidratar tudo (contas/campanhas/adsets/ads/stats + filtros de data) a partir do cache local,
  // se houver, para a tela não aparecer vazia enquanto a busca real na Graph API não termina.
  const cachedMetaBusiness = useState(() =>
    readLocalCache<MetaBusinessCachedData>(LOCAL_CACHE_KEYS.metaBusinessData)
  )[0]
  // Período de data COMPARTILHADO entre esta tela e o Dashboard Financeiro (lib/local-storage-cache.ts)
  // — selecionar um período aqui também vale lá, e vice-versa, em vez de cada tela guardar o seu
  // independente. Prioridade na primeira carga: período compartilhado > cache antigo desta própria
  // tela > "Hoje" (padrão pedido pelo usuário).
  const sharedDateFilter = useState(() =>
    readLocalCache<{ datePreset: string; customRange?: DateRange }>(LOCAL_CACHE_KEYS.sharedDateFilter)
  )[0]

  const [activeTab, setActiveTab] = useState<'accounts' | 'campaigns' | 'adsets' | 'ads'>('campaigns')
  const [datePreset, setDatePreset] = useState(() =>
    sharedDateFilter?.data.datePreset || cachedMetaBusiness?.data.datePreset || 'today'
  )
  const [customRange, setCustomRange] = useState<DateRange | undefined>(() =>
    sharedDateFilter?.data.datePreset ? sharedDateFilter.data.customRange : cachedMetaBusiness?.data.customRange
  )
  // Moeda de exibição (US$/R$): o estado abaixo fica SEMPRE na moeda nativa de cada conta (é o que
  // os editores de orçamento/lance enviam à Meta); a conversão só acontece na hora de renderizar
  // as tabelas (displayAccounts/displayCampaigns/... mais abaixo), item a item.
  const { convertItem, currencyOfAccount } = useCurrency()
  useCurrencyPeriod(datePreset, customRange)
  // Order bump / upsell por linha (vendas por postback atribuídas pelo ID da UTM).
  const salesAttribution = useSalesAttribution(datePreset, customRange)
  const [accounts, setAccounts] = useState<MetaAccount[]>(() => cachedMetaBusiness?.data.accounts || [])
  const [campaigns, setCampaigns] = useState<MetaCampaign[]>(() => cachedMetaBusiness?.data.campaigns || [])
  const [adSets, setAdSets] = useState<MetaAdSet[]>(() => cachedMetaBusiness?.data.adSets || [])
  const [ads, setAds] = useState<MetaAd[]>(() => cachedMetaBusiness?.data.ads || [])
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false)
  // Loading independente por aba — cada uma (Contas/Campanhas/Conjuntos/Anúncios) só busca seus
  // próprios dados na Graph API quando o usuário realmente abre aquela aba pela primeira vez,
  // nunca junto com as demais. Isso evita disparar várias chamadas de uma vez por conta (o que
  // estourava o rate limit do tier "Limited Access" da Meta) — igual ao comportamento observado
  // em ferramentas de tracking de terceiros (ex. ratoeiraads.com.br), que mostram um spinner por
  // aba enquanto buscam só o que aquela aba precisa.
  const [isLoadingAccounts, setIsLoadingAccounts] = useState<boolean>(false)
  const [isLoadingCampaigns, setIsLoadingCampaigns] = useState<boolean>(false)
  const [isLoadingAdSets, setIsLoadingAdSets] = useState<boolean>(false)
  const [isLoadingAds, setIsLoadingAds] = useState<boolean>(false)
  // Quando alguma conta bate no limite de requisições da Meta, as rotas de API retornam
  // { rateLimited: true, retryAfterSeconds } (ver lib/meta-rate-limit.ts) em vez de tentar de
  // novo às cegas. Guardamos até quando devemos evitar novas chamadas — usado para desabilitar
  // o botão "Atualizar" e pausar o carregamento automático das abas enquanto isso durar, em vez
  // de deixar o usuário reforçar o próprio bloqueio clicando em Atualizar repetidamente.
  const [rateLimitedUntil, setRateLimitedUntil] = useState<number | null>(null)
  // Só usado para o texto da contagem regressiva atualizar a cada segundo enquanto bloqueado.
  const [nowTick, setNowTick] = useState<number>(() => Date.now())
  // true só na primeiríssima carga real (sem nada em cache ainda) — usado para não mostrar
  // "Carregando Meta Business..." em cima de dados que já estão na tela vindos do cache.
  const [hasLoadedOnce, setHasLoadedOnce] = useState<boolean>(!!cachedMetaBusiness)
  const [stats, setStats] = useState<MetaBusinessStats>(() => cachedMetaBusiness?.data.stats || {
    totalSpend: 0,
    totalImpressions: 0,
    totalClicks: 0,
    averageCpc: 0,
    averageCtr: 0,
    totalCampaigns: 0,
    totalAdSets: 0,
    totalAds: 0,
    activeCampaigns: 0,
    activeAdSets: 0,
    activeAds: 0
  })
  
  // Filtros globais (removido datePreset e customRange). Por padrão só "Ativo" fica marcado — o
  // usuário decidiu manter a busca trazendo todos os status da Meta (não vale a pena economizar
  // chamada filtrando na origem, ver discussão no doc do projeto), mas a tela deve abrir já
  // mostrando só as campanhas ativas por padrão; o usuário pode trocar pra "Qualquer" ou
  // "Pausado" a qualquer momento no filtro existente ("Arquivado" foi removido do dropdown —
  // ver seção 27 do doc do projeto).
  const [filters, setFilters] = useState({
    // Status por aba (Campanhas/Conjuntos/Anúncios): cada nível tem o seu próprio filtro, para
    // escolher "Ativo" em Campanhas sem esconder conjuntos/anúncios pausados nas outras abas.
    // Por padrão só Campanhas abre em "Ativo"; Conjuntos e Anúncios abrem em "Qualquer", já que
    // herdam o filtro de Campanhas (ver allowedCampaignIds).
    statusByTab: { accounts: [], campaigns: ['ACTIVE'], adsets: [], ads: [] } as Record<'accounts' | 'campaigns' | 'adsets' | 'ads', string[]>,
    // Um valor de busca por aba (Contas/Campanhas/Conjuntos/Anúncios) em vez de uma única string
    // compartilhada — cada aba "lembra" sua própria busca e aparece vazia ao trocar de aba se
    // nada foi digitado ali, em vez de herdar o filtro de nome deixado na aba anterior.
    searchByTab: { accounts: '', campaigns: '', adsets: '', ads: '' } as Record<'accounts' | 'campaigns' | 'adsets' | 'ads', string>,
    accountIds: [] as string[]
  })
  // true só quando o usuário escolheu explicitamente 1+ contas no seletor "Conta de Anúncio"
  // (handleAccountFilter) — nunca setado pelo useEffect de sincronia automática logo abaixo, que
  // também preenche accountIds com todos os ids conhecidos. Sem essa distinção, não dava pra
  // saber (só pelo tamanho da lista) se accountIds representa uma restrição real do usuário ou
  // o preenchimento automático — o que quebraria a otimização de fetch (ver uso mais abaixo) ao
  // permitir selecionar mais de uma conta (antes só existia o caso "exatamente 1" via Select).
  const [accountFilterActive, setAccountFilterActive] = useState(false)

  // Estados de seleção em massa
  const [selectedCampaigns, setSelectedCampaigns] = useState<Set<string>>(new Set())
  const [selectedAdSets, setSelectedAdSets] = useState<Set<string>>(new Set())
  const [selectedAds, setSelectedAds] = useState<Set<string>>(new Set())

  // "Filtrar selecionados" do menu de Ações em massa (BulkActionsMenu) — um por aba, já que cada
  // uma tem sua própria seleção. Reseta sozinho quando a seleção correspondente esvazia, pra não
  // ficar "preso" filtrado numa seleção futura.
  const [campaignsFilterToSelected, setCampaignsFilterToSelected] = useState(false)
  // Ativação agendada (recurso restrito; ver lib/campaign-activations.ts).
  const activationAllowed = useActivationAccess()
  const [activationsOpen, setActivationsOpen] = useState(false)
  const [adSetsFilterToSelected, setAdSetsFilterToSelected] = useState(false)
  useEffect(() => {
    if (selectedCampaigns.size === 0) setCampaignsFilterToSelected(false)
  }, [selectedCampaigns.size])
  useEffect(() => {
    if (selectedAdSets.size === 0) setAdSetsFilterToSelected(false)
  }, [selectedAdSets.size])

  // Estados para métricas avançadas — a seleção/ordem de colunas é persistida por usuário no
  // Supabase (ver hooks/useColumnPreferences.ts e lib/column-preferences.ts), com fallback para
  // o padrão "estilo Meta" (lib/metrics-config.ts -> DEFAULT_METRIC_IDS) enquanto nada foi salvo
  // ainda. `metrics` é sempre derivado de `selectedMetricIds` — única fonte de verdade — em vez
  // de manter um segundo estado independente (o que antes causava a seleção salva "sumir" ao
  // recarregar a página).
  const { metricIds: selectedMetricIds, saveMetricIds } = useColumnPreferences(
    'meta_business_metrics',
    DEFAULT_METRIC_IDS
  )
  const metrics = useMemo<MetricConfig[]>(
    () => buildMetricsFromIds(selectedMetricIds),
    [selectedMetricIds]
  )

  // Coluna "Últ. atualização" (Campanhas e Conjuntos): números do instante de cada alteração feita
  // pelo vmetrics, guardados em change_snapshots (ver lib/change-snapshots.ts). Só busca quando a
  // coluna está visível; `snapshotsVersion` sobe depois de cada alteração para recarregar.
  const [snapshotsVersion, setSnapshotsVersion] = useState(0)
  const [campaignSnapshots, setCampaignSnapshots] = useState<Record<string, ChangeSnapshot[]>>({})
  const [adSetSnapshots, setAdSetSnapshots] = useState<Record<string, ChangeSnapshot[]>>({})
  const lastUpdatesVisible = metrics.some(m => m.id === 'last_updates' && m.visible)
  const campaignIdsKey = campaigns.map(c => c.id).sort().join(',')
  const adSetIdsKey = adSets.map(a => a.id).sort().join(',')
  useEffect(() => {
    if (!lastUpdatesVisible) return
    let cancelled = false
    const load = async (entityType: 'campaign' | 'adset', idsKey: string, setter: (v: Record<string, ChangeSnapshot[]>) => void) => {
      if (!idsKey) return
      try {
        const res = await fetch('/api/meta-business/change-snapshots', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ entityType, ids: idsKey.split(',') })
        })
        const data = await res.json()
        if (!cancelled && data?.success) setter(data.snapshots || {})
      } catch (error) {
        console.error('Erro ao carregar "Últ. atualização":', error)
      }
    }
    void load('campaign', campaignIdsKey, setCampaignSnapshots)
    void load('adset', adSetIdsKey, setAdSetSnapshots)
    return () => {
      cancelled = true
    }
  }, [lastUpdatesVisible, campaignIdsKey, adSetIdsKey, snapshotsVersion])
  const refreshSnapshots = useCallback(() => setSnapshotsVersion(v => v + 1), [])
  // Mudanças de orçamento feitas FORA do vmetrics (Gerenciador da Meta etc.): confere o histórico de
  // alterações da Meta ao abrir a tela e registra o que for novo (ver lib/external-budget-sync.ts).
  // No máx. 1x a cada 5 min por conta; se algo foi registrado, recarrega a coluna.
  const externalSyncAtRef = useRef<Record<string, number>>({})
  // Sobe a cada clique em "Atualizar": força nova conferência do histórico (ignora o intervalo de 5 min).
  const [externalSyncTick, setExternalSyncTick] = useState(0)
  const externalSyncTickSeenRef = useRef(0)
  const accountIdsKey = Array.from(new Set([...campaigns, ...adSets].map(e => String((e as any).account_id || '')).filter(Boolean))).sort().join(',')
  useEffect(() => {
    if (!lastUpdatesVisible || !accountIdsKey) return
    const now = Date.now()
    const forced = externalSyncTick !== externalSyncTickSeenRef.current
    externalSyncTickSeenRef.current = externalSyncTick
    const due = accountIdsKey.split(',').filter(id => forced || now - (externalSyncAtRef.current[id] || 0) > 5 * 60 * 1000)
    if (due.length === 0) return
    due.forEach(id => { externalSyncAtRef.current[id] = now })
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch('/api/meta-business/sync-external-changes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ accountIds: due })
        })
        const data = await res.json()
        if (!cancelled && data?.success && data.recorded > 0) setSnapshotsVersion(v => v + 1)
      } catch (error) {
        console.error('Erro ao conferir histórico de alterações da Meta:', error)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [lastUpdatesVisible, accountIdsKey, externalSyncTick])
  // Colunas de ID só aparecem na aba do próprio nível (ID da Campanha → Campanhas, ID do Conjunto →
  // Conjuntos, ID do Anúncio → Anúncios), mesmo com todas marcadas no seletor de colunas — nas
  // outras abas seriam redundantes ou ficariam sempre "-". Contas não mostra nenhuma delas.
  const metricsByTab = useMemo(() => {
    const idMetrics = ['campaign_id', 'adset_id', 'ad_id']
    const forTab = (ownId?: string) =>
      metrics.filter((m) => !idMetrics.includes(m.id) || m.id === ownId)
    return {
      accounts: forTab(),
      campaigns: forTab('campaign_id'),
      adsets: forTab('adset_id'),
      ads: forTab('ad_id'),
    }
  }, [metrics])
  const [selectedCategory, setSelectedCategory] = useState<string>('all')

  // Refs sempre sincronizados com o estado mais recente (atualizados a cada render, antes de
  // qualquer efeito), para as funções de busca abaixo poderem montar o objeto de cache local
  // completo sem depender de closures potencialmente desatualizadas (ex.: fetchAdSets só
  // busca conjuntos, mas precisa "lembrar" das campanhas/anúncios já carregados para não
  // sobrescrever o cache local com dados vazios).
  const accountsRef = useRef(accounts)
  accountsRef.current = accounts
  const campaignsRef = useRef(campaigns)
  campaignsRef.current = campaigns
  const adSetsRef = useRef(adSets)
  adSetsRef.current = adSets
  const adsRef = useRef(ads)
  adsRef.current = ads

  // Se o período de data for alterado no Dashboard Financeiro (outra aba/janela do navegador
  // aberta na mesma sessão), o evento nativo `storage` avisa esta página em tempo real — sem
  // isso, só veríamos o novo período compartilhado ao recarregar/reabrir esta tela. `storage` só
  // dispara em OUTRAS abas (nunca na que fez a escrita), então não conflita com o próprio
  // `setDatePreset`/`setCustomRange` chamado localmente pelo handler desta página.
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

  // Buscar dados de uma lista de contas ativas para UM endpoint específico, em paralelo entre
  // as contas (mas um endpoint por vez no total) — usado pelas 3 funções de busca abaixo.
  // Retorna também até quando devemos evitar novas chamadas, caso alguma conta tenha
  // retornado `rateLimited: true` (ver lib/meta-rate-limit.ts no servidor) — o maior tempo de
  // espera entre todas as contas consultadas nessa chamada.
  const fetchEndpointForActiveAccounts = useCallback(async <T,>(
    endpoint: 'accounts' | 'campaigns' | 'adsets' | 'ads',
    listKey: 'accounts' | 'campaigns' | 'adSets' | 'ads',
    // Query extra (ex.: &campaignIds=...&adSetIds=...) pra pedir à Meta só os dados da
    // campanha/conjunto já selecionado na tela, em vez de baixar tudo da conta — ver
    // fetchAdSets/fetchAds abaixo.
    scopeQuery: string = '',
    // Se informado, busca SÓ estas contas (as que ainda não foram carregadas para o período/escopo
    // atual); sem ele, usa o filtro "Conta de Anúncio" (ou todas as habilitadas).
    onlyAccountIds?: string[]
  ): Promise<{ items: T[]; rateLimitedUntil: number | null; fetchedIds: string[] }> => {
    // Não filtra mais por account_status (status real da conta perante a Meta, ex.: "Restrita").
    // O único controle de quais contas entram aqui é o toggle habilitar/desabilitar da tela de
    // Integrações (sync_enabled) — já aplicado antes disso, no AppContext (fetchAccounts usa
    // /api/meta/accounts?enabledOnly=true). Antes, contas com status "Restrita" eram excluídas
    // daqui mesmo estando habilitadas em Integrações, causando divergência de contagem entre as
    // duas telas (ex.: 15 habilitadas em Integrações, só 7 aparecendo aqui).
    // Se o usuário já restringiu o filtro "Conta de Anúncio" a uma ou mais contas específicas
    // (MultiSelect — ver seletor mais abaixo), busca só essas contas na Meta em vez de todas as
    // contas habilitadas. Antes, esse filtro sempre foi só visual/client-side — a tela buscava
    // TODAS as contas mesmo com uma selecionada, gastando chamadas à toa e deixando a resposta
    // mais lenta do que precisava (ver pendência registrada no doc do projeto, seção sobre
    // mitigações de rate limit). Usa o flag `accountFilterActive` (e não o tamanho de
    // `filters.accountIds`) de propósito: esse array também é preenchido com TODOS os ids sempre
    // que a aba "Contas" busca de novo (ver useEffect logo abaixo de `accounts`), e essa lista
    // pode estar temporariamente desatualizada (hidratada do cache local) em relação a
    // `facebookAccounts` — restringir por ela nesse caso arriscaria deixar de consultar uma conta
    // recém-habilitada em Integrações que ainda não apareceu no cache da aba Contas.
    // `accountFilterActive` só fica true quando o próprio usuário mexeu no seletor
    // (handleAccountFilter), nunca por esse preenchimento automático.
    const activeAccounts = onlyAccountIds
      ? facebookAccounts.filter((account) => onlyAccountIds.includes(account.id))
      : accountFilterActive && filters.accountIds.length > 0
        ? facebookAccounts.filter((account) => filters.accountIds.includes(account.id))
        : facebookAccounts
    if (activeAccounts.length === 0) return { items: [], rateLimitedUntil: null, fetchedIds: [] }

    const dateQuery = customRange ? `&since=${customRange.since}&until=${customRange.until}` : ''
    // Só pede à Meta os campos das colunas que o usuário deixou visíveis no seletor de métricas
    // (ver lib/insights-fields.ts no servidor) — reduz o "peso" de cada consulta de insights.
    // A rota de accounts ignora esse parâmetro (mantida como estava); as outras três o usam.
    const visibleMetricIds = metrics.filter(m => m.visible).map(m => m.id).join(',')
    const metricsQuery = visibleMetricIds ? `&metricIds=${encodeURIComponent(visibleMetricIds)}` : ''
    let maxRetryAfterSeconds = 0
    const failedAccountIds = new Set<string>()

    const results = await Promise.all(
      activeAccounts.map(async (account) => {
        try {
          const response = await fetch(
            `/api/meta-business/${endpoint}?accountId=${account.id}&datePreset=${datePreset}${dateQuery}${metricsQuery}${scopeQuery}`,
            { credentials: 'include' }
          )
          // Sempre tentamos ler o corpo, mesmo em respostas não-ok (429 de rate limit vem com
          // dados "stale" quando disponíveis, ou listas vazias + o motivo do bloqueio).
          let data: any = {}
          try {
            data = await response.json()
          } catch {
            data = {}
          }

          if (data?.rateLimited) {
            maxRetryAfterSeconds = Math.max(maxRetryAfterSeconds, data.retryAfterSeconds || 60)
          }

          // Resposta sem a lista (erro 5xx, timeout, falha da Meta logo depois de uma escrita...):
          // NÃO é "conta sem itens". Marca a conta como falha para o merge manter o que já está na
          // tela — antes, essa conta entrava em `fetchedIds` com lista vazia e TODAS as suas
          // campanhas sumiam até clicar em "Atualizar" (bug reportado após mudar orçamento).
          if (!Array.isArray(data?.[listKey])) {
            failedAccountIds.add(account.id)
            return [] as T[]
          }
          return data[listKey] as T[]
        } catch (error) {
          console.error(`Error fetching ${endpoint} for account ${account.id}:`, error)
          failedAccountIds.add(account.id)
          return [] as T[]
        }
      })
    )

    return {
      items: results.flat(),
      rateLimitedUntil: maxRetryAfterSeconds > 0 ? Date.now() + maxRetryAfterSeconds * 1000 : null,
      // Contas cuja busca falhou não contam como "buscadas": o merge mantém os itens atuais delas.
      fetchedIds: activeAccounts.filter((account) => !failedAccountIds.has(account.id)).map((account) => account.id)
    }
  }, [facebookAccounts, datePreset, customRange, metrics, filters.accountIds, accountFilterActive])

  const persistCache = useCallback((overrides: Partial<MetaBusinessCachedData>) => {
    const merged: MetaBusinessCachedData = {
      accounts: accountsRef.current,
      campaigns: campaignsRef.current,
      adSets: adSetsRef.current,
      ads: adsRef.current,
      stats,
      datePreset,
      customRange,
      ...overrides
    }
    writeLocalCache<MetaBusinessCachedData>(LOCAL_CACHE_KEYS.metaBusinessData, merged)
  }, [stats, datePreset, customRange])

  // Busca SOB DEMANDA: só roda quando o usuário efetivamente abre a aba "Contas" (ou clica em
  // Atualizar estando nela). Cada aba tem sua própria busca independente agora — nenhuma delas
  // dispara sozinha ao carregar a página, e nenhuma sai "de carona" junto com outra, para nunca
  // gastar cota de rate limit de uma conta com dados que o usuário ainda nem foi olhar.
  const fetchAccounts = useCallback(async (targetAccountIds?: string[]) => {
    try {
      setIsLoadingAccounts(true)
      const accountsResult = await fetchEndpointForActiveAccounts<MetaAccount>('accounts', 'accounts', '', targetAccountIds)
      const resolvedAccounts = mergeFetchedByAccount(accountsRef.current, accountsResult, (a) => a.id)
      setAccounts(resolvedAccounts)
      if (accountsResult.rateLimitedUntil) {
        setRateLimitedUntil(prev => Math.max(prev || 0, accountsResult.rateLimitedUntil!))
        toast.error('Limite de requisições da Meta atingido ao buscar contas. Aguarde antes de tentar de novo.')
      }
      const newStats = calculateStats(resolvedAccounts, campaignsRef.current, adSetsRef.current, adsRef.current)
      persistCache({ accounts: resolvedAccounts, stats: newStats })
      setHasLoadedOnce(true)
    } catch (error) {
      console.error('Error fetching accounts:', error)
      toast.error('Erro ao carregar contas')
    } finally {
      setIsLoadingAccounts(false)
    }
  }, [fetchEndpointForActiveAccounts, persistCache])

  // Busca SOB DEMANDA: mesma lógica de fetchAccounts, para a aba "Campanhas". Antes essa busca
  // saía sempre junto com a de contas (mesmo useCallback); separar as duas faz cada aba consumir
  // só a sua própria fatia de rate limit, e só quando o usuário efetivamente abre aquela aba.
  const fetchCampaigns = useCallback(async (targetAccountIds?: string[]) => {
    try {
      setIsLoadingCampaigns(true)
      const campaignsResult = await fetchEndpointForActiveAccounts<MetaCampaign>('campaigns', 'campaigns', '', targetAccountIds)
      const resolvedCampaigns = mergeFetchedByAccount(campaignsRef.current, campaignsResult, (c) => c.account_id)
      setCampaigns(resolvedCampaigns)
      if (campaignsResult.rateLimitedUntil) {
        setRateLimitedUntil(prev => Math.max(prev || 0, campaignsResult.rateLimitedUntil!))
        toast.error('Limite de requisições da Meta atingido ao buscar campanhas. Aguarde antes de tentar de novo.')
      }
      const newStats = calculateStats(accountsRef.current, resolvedCampaigns, adSetsRef.current, adsRef.current)
      persistCache({ campaigns: resolvedCampaigns, stats: newStats })
      setHasLoadedOnce(true)
    } catch (error) {
      console.error('Error fetching campaigns:', error)
      toast.error('Erro ao carregar campanhas')
    } finally {
      setIsLoadingCampaigns(false)
    }
  }, [fetchEndpointForActiveAccounts, persistCache])

  // Busca LAZY: só roda quando o usuário efetivamente abre a aba "Conjuntos" (ou clica em
  // Atualizar estando nela). Antes disso, essa chamada saía sempre junto com contas/campanhas/
  // anúncios, disparando 4 requisições simultâneas por conta e estourando o rate limit
  // "Limited Access" da Marketing API do Meta bem mais rápido do que o necessário.
  const fetchAdSets = useCallback(async (targetAccountIds?: string[]) => {
    try {
      setIsLoadingAdSets(true)
      // Se já há campanha(s) selecionada(s) na aba Campanhas, pede à Meta só os ad sets
      // daquelas campanhas (filtro nativo da Graph API) em vez de baixar TODOS os ad sets da
      // conta e descartar o resto no cliente — isso é o que fazia reabrir "Conjuntos" com uma
      // campanha selecionada gastar rate limit à toa (às vezes 1000+ ad sets pra mostrar só os
      // de 1 campanha). Ver createAdSetsBatch em lib/facebook-batch-api.ts.
      const campaignScope = selectedCampaigns.size > 0
        ? `&campaignIds=${Array.from(selectedCampaigns).map(encodeURIComponent).join(',')}`
        : ''
      const adSetsResult = await fetchEndpointForActiveAccounts<MetaAdSet>('adsets', 'adSets', campaignScope, targetAccountIds)
      const resolvedAdSets = mergeFetchedByAccount(adSetsRef.current, adSetsResult, (a) => a.account_id)
      setAdSets(resolvedAdSets)
      if (adSetsResult.rateLimitedUntil) {
        setRateLimitedUntil(prev => Math.max(prev || 0, adSetsResult.rateLimitedUntil!))
        toast.error('Limite de requisições da Meta atingido ao buscar conjuntos. Aguarde antes de tentar de novo.')
      }
      const newStats = calculateStats(accountsRef.current, campaignsRef.current, resolvedAdSets, adsRef.current)
      persistCache({ adSets: resolvedAdSets, stats: newStats })
    } catch (error) {
      console.error('Error fetching ad sets:', error)
      toast.error('Erro ao carregar conjuntos de anúncios')
    } finally {
      setIsLoadingAdSets(false)
    }
  }, [fetchEndpointForActiveAccounts, persistCache, selectedCampaigns])

  // Busca LAZY: mesma lógica de fetchAdSets, para a aba "Anúncios".
  const fetchAds = useCallback(async (targetAccountIds?: string[]) => {
    try {
      setIsLoadingAds(true)
      // Mesma lógica de fetchAdSets acima: conjunto selecionado é mais específico que campanha,
      // então tem prioridade no filtro nativo da Graph API.
      const adsScope = selectedAdSets.size > 0
        ? `&adSetIds=${Array.from(selectedAdSets).map(encodeURIComponent).join(',')}`
        : selectedCampaigns.size > 0
          ? `&campaignIds=${Array.from(selectedCampaigns).map(encodeURIComponent).join(',')}`
          : ''
      const adsResult = await fetchEndpointForActiveAccounts<MetaAd>('ads', 'ads', adsScope, targetAccountIds)
      const resolvedAds = mergeFetchedByAccount(adsRef.current, adsResult, (a) => a.account_id)
      setAds(resolvedAds)
      if (adsResult.rateLimitedUntil) {
        setRateLimitedUntil(prev => Math.max(prev || 0, adsResult.rateLimitedUntil!))
        toast.error('Limite de requisições da Meta atingido ao buscar anúncios. Aguarde antes de tentar de novo.')
      }
      const newStats = calculateStats(accountsRef.current, campaignsRef.current, adSetsRef.current, resolvedAds)
      persistCache({ ads: resolvedAds, stats: newStats })
    } catch (error) {
      console.error('Error fetching ads:', error)
      toast.error('Erro ao carregar anúncios')
    } finally {
      setIsLoadingAds(false)
    }
  }, [fetchEndpointForActiveAccounts, persistCache, selectedAdSets, selectedCampaigns])

  const calculateStats = (accounts: MetaAccount[], campaigns: MetaCampaign[], adSets: MetaAdSet[], ads: MetaAd[]): MetaBusinessStats => {
    // Usar dados das contas se disponíveis, senão usar campanhas
    const dataSource = accounts.length > 0 ? accounts : campaigns
    const totalSpend = dataSource.reduce((sum, c) => sum + c.spend, 0)
    const totalImpressions = dataSource.reduce((sum, c) => sum + c.impressions, 0)
    const totalClicks = dataSource.reduce((sum, c) => sum + c.clicks, 0)

    const newStats: MetaBusinessStats = {
      totalSpend,
      totalImpressions,
      totalClicks,
      averageCpc: totalClicks > 0 ? totalSpend / totalClicks : 0,
      averageCtr: totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : 0,
      totalCampaigns: campaigns.length,
      totalAdSets: adSets.length,
      totalAds: ads.length,
      activeCampaigns: campaigns.filter(c => c.status === 'ACTIVE').length,
      activeAdSets: adSets.filter(a => a.status === 'ACTIVE').length,
      activeAds: ads.filter(a => a.status === 'ACTIVE').length
    }

    setStats(newStats)
    return newStats
  }

  // Enquanto bloqueados por rate limit, atualiza a contagem regressiva mostrada no botão
  // "Atualizar" a cada segundo, e libera automaticamente assim que o tempo passar.
  useEffect(() => {
    if (!rateLimitedUntil) return
    const interval = setInterval(() => {
      const now = Date.now()
      setNowTick(now)
      if (now >= rateLimitedUntil) {
        setRateLimitedUntil(null)
      }
    }, 1000)
    return () => clearInterval(interval)
  }, [rateLimitedUntil])

  const isRateLimited = !!rateLimitedUntil && nowTick < rateLimitedUntil
  const rateLimitCountdownSeconds = isRateLimited ? Math.max(Math.ceil((rateLimitedUntil! - nowTick) / 1000), 0) : 0

  // Estado de carregamento "real" da aba ativa (busca automática disparada por troca de data,
  // troca de aba, ou seleção de campanha/conjunto) — separado de isRefreshing, que só cobre o
  // clique manual no botão "Atualizar". Sem isso, trocar o período de data não fazia o ícone
  // girar (nem qualquer outro indicativo visual, já que a tabela mantém os dados antigos na tela
  // enquanto busca os novos), dando a impressão de que nada estava acontecendo durante os ~vários
  // segundos da busca real na Graph API.
  const isActiveTabLoading =
    activeTab === 'accounts' ? isLoadingAccounts :
    activeTab === 'campaigns' ? isLoadingCampaigns :
    activeTab === 'adsets' ? isLoadingAdSets :
    isLoadingAds

  // Chave que identifica o "recorte" atual de dados (período de data selecionado). Usada para
  // saber se os dados já carregados numa aba ainda são válidos para o filtro atual, ou se
  // precisam ser buscados de novo quando o usuário voltar a essa aba (ex.: trocou o período).
  const currentDataKey = `${datePreset}|${customRange?.since || ''}|${customRange?.until || ''}`
  // Conjuntos e Anúncios agora são buscados já filtrados pela campanha/conjunto selecionado
  // (ver fetchAdSets/fetchAds), então a chave de "já carregado" precisa incluir a seleção — do
  // contrário, selecionar uma campanha diferente (ou limpar a seleção) não dispararia uma nova
  // busca, e a aba continuaria mostrando os dados da seleção anterior (ou nenhum dado, se a
  // seleção anterior tiver ficado vazia).
  const selectedCampaignsKey = Array.from(selectedCampaigns).sort().join(',')
  const selectedAdSetsKey = Array.from(selectedAdSets).sort().join(',')

  // Quantos dos conjuntos selecionados realmente aceitam bid_amount editável (lance manual) —
  // usado pelo BulkActionsMenu (aba Conjuntos) pra avisar quando parte da seleção será ignorada.
  const selectedAdSetsEligibleForBid = Array.from(selectedAdSets).filter(id => {
    const adSet = adSets.find(a => a.id === id)
    return !!adSet?.bid_strategy && BID_AMOUNT_STRATEGIES.has(adSet.bid_strategy)
  }).length
  const adSetsDataKey = `${currentDataKey}|campaigns:${selectedCampaignsKey}`
  const adsDataKey = `${currentDataKey}|adsets:${selectedAdSetsKey}|campaigns:${selectedCampaignsKey}`
  const accountsLoadedKeyRef = useRef<string | null>(null)
  const campaignsLoadedKeyRef = useRef<string | null>(null)
  const adSetsLoadedKeyRef = useRef<string | null>(null)
  const adsLoadedKeyRef = useRef<string | null>(null)
  // Cache por conta: para cada aba, guarda em qual "recorte" (período + seleção de campanha/
  // conjunto) cada conta já foi buscada. Trocar a conta no filtro só busca as contas que ainda não
  // estão aqui com o recorte atual — as demais são mostradas na hora a partir do que já está em
  // memória, sem precisar clicar em Atualizar.
  const loadedAccountsRef = useRef<Record<'accounts' | 'campaigns' | 'adsets' | 'ads', Map<string, string>>>({
    accounts: new Map(),
    campaigns: new Map(),
    adsets: new Map(),
    ads: new Map()
  })
  const clearLoadedAccounts = () => {
    Object.values(loadedAccountsRef.current).forEach((m) => m.clear())
  }
  const tabDataKey = (tab: 'accounts' | 'campaigns' | 'adsets' | 'ads') =>
    tab === 'adsets' ? adSetsDataKey : tab === 'ads' ? adsDataKey : currentDataKey
  // Contas que a tela precisa mostrar agora: as do filtro "Conta de Anúncio" ou, sem filtro, todas.
  const neededAccountIds = () =>
    (accountFilterActive && filters.accountIds.length > 0
      ? facebookAccounts.filter((account) => filters.accountIds.includes(account.id))
      : facebookAccounts
    ).map((account) => account.id)

  // Quando a lista de contas habilitadas muda (ex.: o usuário desabilitou/habilitou contas em
  // Integrações > Ver Contas e voltou pra cá): (1) descarta do estado local (hidratado do cache do
  // navegador) tudo que pertence a contas que não estão mais habilitadas; (2) zera as marcas de
  // "aba já carregada" pra que a aba aberta busque de novo com o novo conjunto de contas — antes,
  // essas marcas só olhavam o período de data e a busca nunca repetia sozinha, então a tela
  // seguia mostrando as contas antigas até recarregar a página. Declarado antes do efeito de busca
  // abaixo de propósito: os dois rodam na mesma renderização, nesta ordem.
  const enabledAccountsSigRef = useRef<string | null>(null)
  useEffect(() => {
    if (!accountsFresh) return
    const enabledIds = new Set(facebookAccounts.map((account) => normalizeAccountId(account.id)))
    const signature = Array.from(enabledIds).sort().join(',')

    if (enabledAccountsSigRef.current !== null && enabledAccountsSigRef.current !== signature) {
      accountsLoadedKeyRef.current = null
      campaignsLoadedKeyRef.current = null
      adSetsLoadedKeyRef.current = null
      adsLoadedKeyRef.current = null
      clearLoadedAccounts()
    }
    enabledAccountsSigRef.current = signature

    if (facebookAccounts.length > 0) {
      const nextAccounts = accountsRef.current.filter((a) => enabledIds.has(normalizeAccountId(a.id)))
      const nextCampaigns = campaignsRef.current.filter((c) => enabledIds.has(normalizeAccountId(c.account_id)))
      const nextAdSets = adSetsRef.current.filter((a) => enabledIds.has(normalizeAccountId(a.account_id)))
      const nextAds = adsRef.current.filter((a) => enabledIds.has(normalizeAccountId(a.account_id)))
      if (
        nextAccounts.length !== accountsRef.current.length ||
        nextCampaigns.length !== campaignsRef.current.length ||
        nextAdSets.length !== adSetsRef.current.length ||
        nextAds.length !== adsRef.current.length
      ) {
        setAccounts(nextAccounts)
        setCampaigns(nextCampaigns)
        setAdSets(nextAdSets)
        setAds(nextAds)
        const prunedStats = calculateStats(nextAccounts, nextCampaigns, nextAdSets, nextAds)
        persistCache({ accounts: nextAccounts, campaigns: nextCampaigns, adSets: nextAdSets, ads: nextAds, stats: prunedStats })
      }
    }

    // Se o filtro "Conta de Anúncio" apontava pra contas que foram desabilitadas, tira elas dali
    // (e desliga o filtro se não sobrou nenhuma) — senão a busca consultaria zero contas.
    if (filters.accountIds.length > 0) {
      const stillEnabled = filters.accountIds.filter((id) => enabledIds.has(normalizeAccountId(id)))
      if (stillEnabled.length !== filters.accountIds.length) {
        setFilters((prev) => ({ ...prev, accountIds: stillEnabled }))
        if (stillEnabled.length === 0) setAccountFilterActive(false)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facebookAccounts, accountsFresh])

  // Busca SOB DEMANDA para as 4 abas (Contas/Campanhas/Conjuntos/Anúncios): cada uma só é
  // buscada na Graph API quando o usuário efetivamente abre aquela aba pela primeira vez (ou
  // quando o período de data muda e ele volta a essa aba) — nenhuma busca dispara sozinha ao
  // carregar a página, e nenhuma sai junto com outra aba. Isso garante no máximo 1 chamada por
  // conta de cada vez (a da aba que o usuário está realmente olhando), em vez de várias
  // simultâneas — o padrão que efetivamente evita estourar o rate limit "Limited Access" da
  // Meta, igual ao comportamento observado em ferramentas de tracking de terceiros (ex.
  // ratoeiraads.com.br), que buscam e mostram um spinner por aba, sob demanda.
  useEffect(() => {
    // Só age depois que a lista de contas foi confirmada no servidor nesta navegação. Antes
    // disso `facebookAccounts` pode ser a lista antiga (localStorage / tela anterior), e buscar
    // agora gastaria cota de requisições da Meta com contas que acabaram de ser desabilitadas.
    if (!accountsFresh) return
    if (facebookAccounts.length === 0) {
      // Nenhuma conta conectada no AppContext. Enquanto ele ainda está carregando a lista real
      // (accountsLoading), não mexe em nada — evita apagar dados válidos por causa de uma
      // janela inicial vazia antes da primeira resposta chegar. Só limpa quando o AppContext já
      // confirmou definitivamente "zero contas": sem isso, o cache local desta tela
      // (`metaBusinessData`, hidratado direto do localStorage na montagem) continuava mostrando
      // contas/campanhas/conjuntos/anúncios de uma conexão já removida em Integrações para
      // sempre — esta tela nunca tinha motivo pra rebuscar e sobrescrever esse cache, porque o
      // efeito abaixo simplesmente não fazia nada com 0 contas. Ver seção 41 do doc do projeto.
      if (!accountsLoading && (accountsRef.current.length > 0 || campaignsRef.current.length > 0 || adSetsRef.current.length > 0 || adsRef.current.length > 0)) {
        accountsLoadedKeyRef.current = null
        campaignsLoadedKeyRef.current = null
        adSetsLoadedKeyRef.current = null
        adsLoadedKeyRef.current = null
        clearLoadedAccounts()
        setAccounts([])
        setCampaigns([])
        setAdSets([])
        setAds([])
        const emptyStats = calculateStats([], [], [], [])
        setStats(emptyStats)
        persistCache({ accounts: [], campaigns: [], adSets: [], ads: [], stats: emptyStats })
      }
      return
    }
    // Não dispara enquanto bloqueados por rate limit; quando o bloqueio acabar, o usuário pode
    // trocar de aba de novo ou clicar em Atualizar para tentar de fato.
    if (isRateLimited) return

    // Busca só as contas que ainda não foram carregadas para o recorte atual desta aba. Trocar a
    // conta no filtro, ou voltar a uma já vista, não rebusca o que já está em memória.
    const key = tabDataKey(activeTab)
    const loadedMap = loadedAccountsRef.current[activeTab]
    const missing = neededAccountIds().filter((id) => loadedMap.get(id) !== key)
    if (missing.length === 0) return
    missing.forEach((id) => loadedMap.set(id, key))

    if (activeTab === 'accounts') {
      accountsLoadedKeyRef.current = key
      fetchAccounts(missing)
    } else if (activeTab === 'campaigns') {
      campaignsLoadedKeyRef.current = key
      fetchCampaigns(missing)
    } else if (activeTab === 'adsets') {
      adSetsLoadedKeyRef.current = key
      fetchAdSets(missing)
    } else if (activeTab === 'ads') {
      adsLoadedKeyRef.current = key
      fetchAds(missing)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, facebookAccounts, currentDataKey, adSetsDataKey, adsDataKey, isRateLimited, accountsLoading, accountsFresh, persistCache, filters.accountIds, accountFilterActive])

  // (Removido o useEffect que preenchia filters.accountIds com TODOS os ids sempre que `accounts`
  // mudava. Array vazio já significa "nenhum filtro/todas as contas" em todo lugar que lê
  // filters.accountIds — fetchEndpointForActiveAccounts usa accountFilterActive pra decidir
  // quando restringir, e os filteredX tratam length 0 como "não filtra". Preencher com a lista
  // inteira só causava o MultiSelect de "Conta de Anúncio" mostrar todas as contas marcadas como
  // selecionadas por padrão, já que ele lê filters.accountIds diretamente.)

  const handleRefresh = useDebounce('meta-business-refresh', async () => {
    // Se alguma conta acabou de bater no limite de requisições da Meta, não insiste — a própria
    // Meta recomenda parar de chamar nesse caso, já que continuar só aumenta o bloqueio. O botão
    // já fica desabilitado nesse período, mas essa checagem cobre chamadas vindas de outro lugar.
    if (isRateLimited) {
      toast.error(`Aguarde ${rateLimitCountdownSeconds}s: limite de requisições da Meta ainda ativo.`)
      return
    }

    try {
      setIsRefreshing(true)
      await refreshAccounts()
      setExternalSyncTick(t => t + 1) // confere também o histórico de alterações da Meta (coluna Última Atualização)
      // O botão Atualizar rebusca as contas do filtro atual (mesclando com as já carregadas de
      // outras contas) e marca todas como carregadas para o recorte atual.
      const refreshIds = neededAccountIds()
      const refreshKey = tabDataKey(activeTab)
      refreshIds.forEach((id) => loadedAccountsRef.current[activeTab].set(id, refreshKey))
      // Atualiza só a aba que está aberta no momento — um refresh manual não precisa (e não deve)
      // gastar rate limit buscando as outras 3 abas que o usuário nem está olhando agora.
      if (activeTab === 'accounts') {
        await fetchAccounts()
      } else if (activeTab === 'campaigns') {
        await fetchCampaigns()
      } else if (activeTab === 'adsets') {
        await fetchAdSets()
      } else if (activeTab === 'ads') {
        await fetchAds()
      }
      if (!isRateLimited) {
        toast.success('Dados atualizados!')
      }
    } finally {
      setIsRefreshing(false)
    }
  }, 2000)

  const handleDatePresetChange = (preset: string) => {
    setDatePreset(preset)
    if (preset !== 'custom') {
      setCustomRange(undefined)
      // Propaga o novo período pro Dashboard Financeiro (e qualquer outra aba/tela aberta) via
      // localStorage compartilhado — ver comentário em lib/local-storage-cache.ts.
      writeLocalCache(LOCAL_CACHE_KEYS.sharedDateFilter, { datePreset: preset, customRange: undefined })
    }
  }

  const handleCustomRangeChange = (range: DateRange) => {
    setCustomRange(range)
    writeLocalCache(LOCAL_CACHE_KEYS.sharedDateFilter, { datePreset: 'custom', customRange: range })
  }

  const handleSearchChange = (search: string) => {
    setFilters(prev => ({
      ...prev,
      searchByTab: { ...prev.searchByTab, [activeTab]: search }
    }))
  }

  const handleStatusFilter = (status: string[]) => {
    setFilters(prev => ({
      ...prev,
      statusByTab: { ...prev.statusByTab, [activeTab]: status }
    }))
    // Ao trocar o status, limpa a seleção do próprio nível e dos níveis abaixo (drill-down).
    // Sem isso, uma seleção feita com o filtro em "Ativo" (ex.: "Selecionar todos" em
    // Campanhas) continuava escopando Conjuntos/Anúncios só àquelas campanhas mesmo depois de
    // trocar para "Qualquer" — o escopo em fetchAdSets/fetchAds depende de selectedCampaigns,
    // não do filtro. Limpar também dispara a rebusca automática sem esse escopo. Já os níveis
    // acima NÃO são limpos: mudar o status em Conjuntos não deve desfazer a campanha escolhida.
    if (activeTab === 'campaigns') setSelectedCampaigns(new Set())
    if (activeTab === 'campaigns' || activeTab === 'adsets') setSelectedAdSets(new Set())
    setSelectedAds(new Set())
  }


  const handleAccountFilter = (accountIds: string[]) => {
    setAccountFilterActive(accountIds.length > 0)
    setFilters(prev => ({
      ...prev,
      accountIds
    }))
  }

  // Chamado quando o usuário salva uma nova seleção/ordem no modal de colunas — persiste no
  // Supabase (por usuário) via useColumnPreferences, o que atualiza `metrics` automaticamente
  // (derivado de selectedMetricIds acima).
  const handleMetricsChange = (metricIds: string[]) => {
    saveMetricIds(metricIds)
  }

  const handleCategoryChange = (category: string) => {
    setSelectedCategory(category)
  }


  // Funções de seleção em massa
  const handleSelectAll = (type: 'campaigns' | 'adsets' | 'ads') => {
    if (type === 'campaigns') {
      setSelectedCampaigns(new Set(campaigns.map(c => c.id)))
    } else if (type === 'adsets') {
      setSelectedAdSets(new Set(adSets.map(a => a.id)))
    } else if (type === 'ads') {
      setSelectedAds(new Set(ads.map(a => a.id)))
    }
  }

  const handleDeselectAll = (type: 'campaigns' | 'adsets' | 'ads') => {
    if (type === 'campaigns') {
      setSelectedCampaigns(new Set())
    } else if (type === 'adsets') {
      setSelectedAdSets(new Set())
    } else if (type === 'ads') {
      setSelectedAds(new Set())
    }
  }

  const handleToggleStatus = async (type: 'campaigns' | 'adsets' | 'ads', id: string, currentStatus: string) => {
    const newStatus = currentStatus === 'ACTIVE' ? 'PAUSED' : 'ACTIVE'

    // Descobre a conta dona desse item para o servidor resolver o token certo — necessário desde
    // que o painel passou a mostrar contas de conexões/logins diferentes ao mesmo tempo (ver
    // resolveMetaAccessToken em lib/meta-connections.ts e a seção correspondente do doc do
    // projeto). Sem isso, o servidor caía sempre no cookie único, que só tem o token da última
    // conta conectada.
    const sourceItems = type === 'campaigns' ? campaigns : type === 'adsets' ? adSets : ads
    const accountId = sourceItems.find(item => item.id === id)?.account_id

    try {
      const response = await fetch(`/api/meta-business/${type}/${id}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ status: newStatus, accountId }),
        credentials: 'include'
      })

      if (response.ok) {
        toast.success(`${type === 'campaigns' ? 'Campanha' : type === 'adsets' ? 'Conjunto' : 'Anúncio'} ${newStatus === 'ACTIVE' ? 'ativado' : 'pausado'}!`)
        refreshSnapshots()
        // Atualização otimista: a Meta já confirmou a mudança (response.ok), então refletimos
        // isso no estado local IMEDIATAMENTE, antes da busca de sincronização abaixo rodar. Sem
        // isso, a tela dependia inteiramente dessa busca pra "trazer de volta" o novo status — e
        // se ela caísse num bloqueio de rate limit ativo, a rota devolve o último dado bom
        // (lastGood, no servidor), que ainda reflete o status de ANTES do toggle, sobrescrevendo
        // a mudança real que acabou de acontecer na Meta. `resolveFetchedItems` (usado dentro de
        // fetchCampaigns/fetchAdSets/fetchAds) protege essa atualização otimista de
        // ser revertida por essa busca seguinte.
        const applyOptimisticStatus = <T extends { id: string; status: string; effective_status?: string }>(item: T): T =>
          item.id === id ? { ...item, status: newStatus, effective_status: newStatus } : item
        if (type === 'campaigns') setCampaigns(prev => prev.map(applyOptimisticStatus))
        else if (type === 'adsets') setAdSets(prev => prev.map(applyOptimisticStatus))
        else setAds(prev => prev.map(applyOptimisticStatus))

        // Recarregar só os dados do tipo alterado (campanhas/conjuntos/anúncios), não tudo —
        // mantém tudo em sincronia com a Meta em segundo plano, sem bloquear a UI. Não recarrega
        // contas aqui: um toggle de status de campanha não muda nada na aba Contas, então
        // refazer aquela busca só gastaria rate limit à toa.
        if (type === 'campaigns') await fetchCampaigns()
        else if (type === 'adsets') await fetchAdSets()
        else await fetchAds()
      } else {
        const error = await response.json()
        toast.error(error.message || 'Erro ao alterar status')
      }
    } catch (error) {
      console.error('Error updating status:', error)
      toast.error('Erro ao alterar status')
    }
  }

  const handleBulkStatusUpdate = async (type: 'campaigns' | 'adsets' | 'ads', status: string) => {
    const selectedIds = type === 'campaigns' ? Array.from(selectedCampaigns) : 
                       type === 'adsets' ? Array.from(selectedAdSets) : 
                       Array.from(selectedAds)

    if (selectedIds.length === 0) {
      toast.error('Nenhum item selecionado')
      return
    }

    // Ver comentário equivalente em handleToggleStatus — cada item selecionado leva sua própria
    // account_id para o servidor poder resolver o token certo por item (podem vir de conexões
    // diferentes).
    const sourceItems = type === 'campaigns' ? campaigns : type === 'adsets' ? adSets : ads
    const items = selectedIds.map(id => ({
      id,
      accountId: sourceItems.find(item => item.id === id)?.account_id
    }))

    try {
      const response = await fetch(`/api/meta-business/${type}/bulk-status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ items, status }),
        credentials: 'include'
      })

      if (response.ok) {
        toast.success(`${selectedIds.length} ${type === 'campaigns' ? 'campanhas' : type === 'adsets' ? 'conjuntos' : 'anúncios'} ${status === 'ACTIVE' ? 'ativados' : 'pausados'}!`)
        refreshSnapshots()
        // Mesma atualização otimista do toggle individual (ver handleToggleStatus) — aplica o
        // novo status localmente para todos os itens selecionados antes da busca de sincronização.
        const applyOptimisticStatus = <T extends { id: string; status: string; effective_status?: string }>(item: T): T =>
          selectedIds.includes(item.id) ? { ...item, status, effective_status: status } : item
        if (type === 'campaigns') setCampaigns(prev => prev.map(applyOptimisticStatus))
        else if (type === 'adsets') setAdSets(prev => prev.map(applyOptimisticStatus))
        else setAds(prev => prev.map(applyOptimisticStatus))

        // Recarregar só os dados do tipo alterado (campanhas/conjuntos/anúncios), não tudo.
        if (type === 'campaigns') await fetchCampaigns()
        else if (type === 'adsets') await fetchAdSets()
        else await fetchAds()
        // Limpar seleção
        if (type === 'campaigns') setSelectedCampaigns(new Set())
        else if (type === 'adsets') setSelectedAdSets(new Set())
        else setSelectedAds(new Set())
      } else {
        const error = await response.json()
        toast.error(error.message || 'Erro ao alterar status em lote')
      }
    } catch (error) {
      console.error('Error bulk updating status:', error)
      toast.error('Erro ao alterar status em lote')
    }
  }

  const handleBudgetUpdate = async (type: 'campaigns' | 'adsets', id: string, budget: number, budgetType: 'daily' | 'lifetime') => {
    try {
      refreshSnapshots()
      markRecentlyEdited(id)
      // Atualizar o estado local imediatamente para feedback visual
      if (type === 'campaigns') {
        setCampaigns(prev => prev.map(campaign => 
          campaign.id === id 
            ? { 
                ...campaign, 
                [budgetType === 'daily' ? 'daily_budget' : 'lifetime_budget']: budget,
                budget_type: budgetType
              }
            : campaign
        ))
      } else if (type === 'adsets') {
        setAdSets(prev => prev.map(adSet => 
          adSet.id === id 
            ? { 
                ...adSet, 
                [budgetType === 'daily' ? 'daily_budget' : 'lifetime_budget']: budget,
                budget_type: budgetType
              }
            : adSet
        ))
      }

      // Recarregar dados em background para sincronizar com o servidor. Se essa busca cair num
      // bloqueio de rate limit ativo, `resolveFetchedItems` (dentro de fetchCampaigns/fetchAdSets)
      // mantém o valor otimista acima em vez de deixar o fallback do servidor (lastGood,
      // potencialmente com o orçamento antigo) sobrescrevê-lo.
      // Sincroniza só a conta do item alterado (em vez de todas as contas): menos chamadas à Meta
      // logo depois de uma escrita e nenhuma outra conta é tocada.
      const accountId = type === 'campaigns'
        ? campaignsRef.current.find(c => c.id === id)?.account_id
        : adSetsRef.current.find(a => a.id === id)?.account_id
      const targetIds = accountId
        ? facebookAccounts.filter(a => normalizeAccountId(a.id) === normalizeAccountId(accountId)).map(a => a.id)
        : undefined
      setTimeout(() => {
        const only = targetIds && targetIds.length > 0 ? targetIds : undefined
        if (type === 'campaigns') fetchCampaigns(only)
        else fetchAdSets(only)
      }, 1000)
      // Segunda sincronização, quando a Meta já assentou o status/métricas pós-edição.
      setTimeout(() => {
        const only = targetIds && targetIds.length > 0 ? targetIds : undefined
        if (type === 'campaigns') fetchCampaigns(only)
        else fetchAdSets(only)
      }, 15000)
    } catch (error) {
      console.error('Error updating budget state:', error)
    }
  }

  const handleBidUpdate = async (id: string, bidAmount: number) => {
    try {
      refreshSnapshots()
      markRecentlyEdited(id)
      // Mesmo padrão de handleBudgetUpdate: a chamada à Graph API já aconteceu dentro do
      // BidEditor (via onUpdate) antes deste handler ser chamado — aqui só refletimos o novo
      // limite de lance no estado local e agendamos uma busca de sincronização em segundo plano.
      setAdSets(prev => prev.map(adSet =>
        adSet.id === id ? { ...adSet, bid_amount: bidAmount } : adSet
      ))

      setTimeout(() => {
        fetchAdSets()
      }, 1000)
    } catch (error) {
      console.error('Error updating bid state:', error)
    }
  }

  const handleBulkBidUpdate = async (ids: string[], bidAmount: number) => {
    if (ids.length === 0) {
      toast.error('Nenhum conjunto selecionado')
      return
    }

    // Cada item leva sua própria account_id (pro servidor resolver o token certo) e bid_strategy
    // atual (pra rota decidir, por item, se aplica ou ignora) — mesmo padrão de
    // handleBulkStatusUpdate, só que aplicando um único valor de bid a todos de uma vez.
    const items = ids.map(id => {
      const adSet = adSets.find(a => a.id === id)
      return { id, accountId: adSet?.account_id, bidStrategy: adSet?.bid_strategy }
    })

    try {
      const response = await fetch('/api/meta-business/adsets/bulk-bid', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ items, bidAmount }),
        credentials: 'include'
      })

      if (response.ok) {
        const data = await response.json()
        const { successful, skipped, failed } = data.results as {
          successful: string[]
          skipped: { id: string; reason: string }[]
          failed: { id: string; error: string }[]
        }

        if (successful.length > 0) {
          toast.success(`Limite de lance atualizado em ${successful.length} conjunto${successful.length === 1 ? '' : 's'}!`)
        }
        if (skipped.length > 0) {
          toast(`${skipped.length} conjunto${skipped.length === 1 ? '' : 's'} ignorado${skipped.length === 1 ? '' : 's'} (lance automático/ROAS)`)
        }
        if (failed.length > 0) {
          toast.error(`${failed.length} conjunto${failed.length === 1 ? '' : 's'} falhou ao atualizar o lance`)
        }

        refreshSnapshots()
        // Atualização otimista só dos que tiveram sucesso — mesmo padrão de handleBidUpdate.
        setAdSets(prev => prev.map(adSet =>
          successful.includes(adSet.id) ? { ...adSet, bid_amount: bidAmount } : adSet
        ))
        setSelectedAdSets(new Set())

        setTimeout(() => {
          fetchAdSets()
        }, 1000)
      } else {
        const error = await response.json()
        toast.error(error.error || 'Erro ao alterar limite de lance em lote')
      }
    } catch (error) {
      console.error('Error bulk updating bid:', error)
      toast.error('Erro ao alterar limite de lance em lote')
    }
  }

  const handleNameUpdate = async (type: 'campaigns' | 'adsets' | 'ads', id: string, name: string) => {
    try {
      // Mesmo padrão de handleBudgetUpdate: a chamada à Graph API já aconteceu dentro do
      // componente da tabela (NameEditor, via onUpdate) antes deste handler ser chamado — aqui só
      // refletimos o novo nome no estado local imediatamente e agendamos uma busca de sincronização
      // em segundo plano.
      if (type === 'campaigns') {
        setCampaigns(prev => prev.map(campaign =>
          campaign.id === id ? { ...campaign, name } : campaign
        ))
      } else if (type === 'adsets') {
        setAdSets(prev => prev.map(adSet =>
          adSet.id === id ? { ...adSet, name } : adSet
        ))
      } else {
        setAds(prev => prev.map(ad =>
          ad.id === id ? { ...ad, name } : ad
        ))
      }

      setTimeout(() => {
        if (type === 'campaigns') fetchCampaigns()
        else if (type === 'adsets') fetchAdSets()
        else fetchAds()
      }, 1000)
    } catch (error) {
      console.error('Error updating name state:', error)
    }
  }

  // Filtro de Status compara contra effective_status, não status — status é só o "interruptor"
  // que o próprio item tem (ACTIVE/PAUSED), enquanto effective_status já reflete a herança da
  // hierarquia da Meta (um conjunto/anúncio com status ACTIVE, mas cuja campanha-mãe está
  // pausada, vem da API com effective_status CAMPAIGN_PAUSED — ver StatusToggle.tsx). Sem isso,
  // o filtro "Ativo" nas abas Conjuntos/Anúncios (sem nenhuma campanha selecionada) trazia
  // também conjuntos/anúncios "ligados" de campanhas pausadas, que na prática não estão
  // rodando. O dropdown de Status só tem duas opções (Ativo/Pausado — ver options do <Select>
  // abaixo), então isso vira uma checagem binária: "está de fato ativo" ou não.
  // Opção "Veiculado" ('SPENT'): ignora o status e mantém só quem teve gasto > 0 ou impressões > 0
  // no intervalo de datas escolhido (ativas e pausadas) — esconde campanhas antigas que não
  // entregaram nada no período. Usa os dados já carregados, sem chamada extra à Meta.
  // Itens editados agora há pouco (id -> até quando vale). Ver comentário em matchesStatusFilter.
  const recentEditsRef = useRef<Map<string, number>>(new Map())
  const [, setRecentEditsTick] = useState(0)
  const isRecentlyEdited = (id: string) => (recentEditsRef.current.get(id) ?? 0) > Date.now()
  const markRecentlyEdited = (id: string, ms = 120_000) => {
    recentEditsRef.current.set(id, Date.now() + ms)
    // Re-renderiza quando a janela acaba, para o filtro voltar a valer com o status real.
    setTimeout(() => setRecentEditsTick(t => t + 1), ms + 500)
  }

  const matchesStatusFilter = (
    item: { id?: string; status: string; effective_status: string; spend?: number; impressions?: number },
    tab: 'campaigns' | 'adsets' | 'ads'
  ): boolean => {
    const statusFilter = filters.statusByTab[tab]
    if (statusFilter.length === 0) return true
    // Item que o usuário acabou de editar (orçamento/lance): logo depois da escrita a Meta pode
    // devolver por alguns segundos um effective_status transitório (ou métricas zeradas) mesmo com
    // status ACTIVE, e o filtro "Ativo"/"Veiculado" escondia a linha até clicar em Atualizar. Por
    // um tempo curto ela continua visível enquanto o status real for ACTIVE.
    if (item.id && item.status === 'ACTIVE' && (statusFilter.includes('ACTIVE') || statusFilter.includes('SPENT')) && isRecentlyEdited(item.id)) return true
    if (statusFilter.includes('SPENT')) return (Number(item.spend) || 0) > 0 || (Number(item.impressions) || 0) > 0
    const wantsActive = statusFilter.includes('ACTIVE')
    const isEffectivelyActive = item.effective_status === 'ACTIVE'
    return wantsActive === isEffectivelyActive
  }

  // Filtrar dados baseado nos filtros
  const filteredAccounts = accounts.filter(account => {
    if (filters.searchByTab.accounts && !account.name.toLowerCase().includes(filters.searchByTab.accounts.toLowerCase())) return false
    if (filters.accountIds.length > 0 && !filters.accountIds.includes(account.id)) return false
    return true
  })

  const filteredCampaigns = campaigns.filter(campaign => {
    if (filters.searchByTab.campaigns && !campaign.name.toLowerCase().includes(filters.searchByTab.campaigns.toLowerCase())) return false
    if (!matchesStatusFilter(campaign, 'campaigns')) return false
    if (filters.accountIds.length > 0 && !filters.accountIds.includes(campaign.account_id)) return false
    return true
  })

  // Conjuntos e Anúncios herdam o filtro de Status do nível de Campanhas: só entram os que
  // pertencem a campanhas que passam no Status escolhido na aba Campanhas (ex.: "Veiculado" ou
  // "Ativo"), além do próprio filtro de Status da aba. Só vale quando as campanhas do período
  // atual já foram carregadas (a busca é sob demanda por aba, então abrir direto Conjuntos/
  // Anúncios sem passar por Campanhas não tem essa lista) e quando o Status de Campanhas não é
  // "Qualquer".
  const allowedCampaignIds: Set<string> | null =
    filters.statusByTab.campaigns.length > 0 && campaigns.length > 0 && campaignsLoadedKeyRef.current === currentDataKey
      ? new Set(campaigns.filter(c => matchesStatusFilter(c, 'campaigns')).map(c => c.id))
      : null

  const filteredAdSets = adSets.filter(adSet => {
    if (allowedCampaignIds && !allowedCampaignIds.has(adSet.campaign_id)) return false
    if (filters.searchByTab.adsets && !adSet.name.toLowerCase().includes(filters.searchByTab.adsets.toLowerCase())) return false
    if (!matchesStatusFilter(adSet, 'adsets')) return false
    if (filters.accountIds.length > 0 && !filters.accountIds.includes(adSet.account_id)) return false
    // Drill-down: campanhas marcadas na aba Campanhas escopam os Conjuntos exibidos aqui, igual
    // ao Gerenciador de Anúncios nativo (selecionar campanha(s) e abrir "Conjuntos de anúncios
    // para N Campanha(s)"). Ver selectedCampaigns/selectedAdSets mais acima.
    if (selectedCampaigns.size > 0 && !selectedCampaigns.has(adSet.campaign_id)) return false
    return true
  })

  const filteredAds = ads.filter(ad => {
    if (allowedCampaignIds && !allowedCampaignIds.has(ad.campaign_id)) return false
    if (filters.searchByTab.ads && !ad.name.toLowerCase().includes(filters.searchByTab.ads.toLowerCase())) return false
    if (!matchesStatusFilter(ad, 'ads')) return false
    if (filters.accountIds.length > 0 && !filters.accountIds.includes(ad.account_id)) return false
    // Drill-down: prioriza o escopo de Conjuntos selecionados; sem isso, cai pro escopo de
    // Campanhas selecionadas — mesma hierarquia Campanha > Conjunto > Anúncio do painel nativo.
    if (selectedAdSets.size > 0) {
      if (!selectedAdSets.has(ad.adset_id)) return false
    } else if (selectedCampaigns.size > 0 && !selectedCampaigns.has(ad.campaign_id)) {
      return false
    }
    return true
  })

  // Versões convertidas para a moeda de exibição — só estas vão para as tabelas. Cada item é
  // convertido pela moeda da PRÓPRIA conta antes de a tabela somar o rodapé de totais.
  const displayAccounts = filteredAccounts.map(a => convertItem(a, currencyOfAccount(a.id)))
  const displayCampaigns = filteredCampaigns.map(c => salesAttribution.decorate('campaigns', convertItem(c)))
  const displayAdSets = filteredAdSets.map(a => salesAttribution.decorate('adsets', convertItem(a)))
  const displayAds = filteredAds.map(a => salesAttribution.decorate('ads', convertItem(a)))

  // Só bloqueia a tela inteira com o spinner se não houver NADA em cache para mostrar
  // (nem contas do Facebook, nem dados salvos do Meta Business de uma visita anterior).
  // Caso contrário, mostra os dados salvos imediatamente e atualiza em segundo plano
  // (indicado pelo ícone de "Atualizar" girando via isRefreshing).
  if (accountsLoading && !hasLoadedOnce) {
    return (
      <div className="flex h-screen bg-gray-50 dark:bg-gray-900">
        <Sidebar />
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center">
            <RefreshCw className="w-8 h-8 animate-spin text-brand-600 mx-auto mb-4" />
            <p className="text-gray-600 dark:text-gray-400">Carregando Meta Business...</p>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-screen bg-gray-50 dark:bg-gray-900">
      <Sidebar />
      
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* main mantém overflow-y-auto como rede de segurança (ex.: filtros quebrando em várias
            linhas numa tela estreita), mas em telas normais quem preenche o espaço é o card de
            abas/tabela logo abaixo (flex-1 min-h-0) — a tabela se adapta à altura real da
            primeira dobra em vez de uma altura fixa em vh/calc que sobra ou falta espaço
            dependendo do monitor. */}
        <main className="flex-1 overflow-y-auto pt-3 px-4 md:px-6 flex flex-col">
          {/* Só opacity na animação de entrada — sem "y" (que o Framer Motion resolve como
              transform: translateY(...) e mantém como estilo inline mesmo depois da animação
              terminar). Esse motion.div é ancestral de toda a área rolável da tabela, e um
              transform em qualquer ancestral de um elemento sticky pode mudar a referência de
              posicionamento dele, causando a instabilidade de "colunas se empurrando" durante o
              scroll lateral relatada nas 4 abas — a causa não estava na tabela em si. */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.5 }}
            className="space-y-6 flex-1 flex flex-col min-h-0"
          >
            {/* PageHeader + card de filtros com espaçamento próprio bem mais justo (space-y-3)
                do que o space-y-6 usado entre este bloco e o card de abas/tabela logo abaixo —
                mesmo padrão aplicado no Dashboard Financeiro: são duas peças do mesmo
                "cabeçalho" da tela, não seções de conteúdo distintas. */}
            <div className="space-y-3">
              <PageHeader title="Meta Ads" />

              {/* Filtros — layout em grade com rótulo acima de cada campo (estilo trackers como a
                  UTMify), em vez dos cards de estatísticas + barra de filtros em linha única que
                  existiam antes. */}
              <div className="bg-white dark:bg-gray-800 rounded-lg p-3 border border-gray-200 dark:border-gray-700">
              {/* No desktop (lg+) as 2 últimas colunas (Data e os botões) têm largura do próprio conteúdo
                  (`auto`) e Nome/Status/Conta têm a MESMA largura (no máx. 180px) e o espaço que sobra fica na última coluna, que empurra os botões para a direita: assim, quando aparece o botão de ações em
                  massa (campanha selecionada) os botões não passam por cima do campo Data. */}
              <div className={`grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-3 items-end ${activeTab === 'accounts' ? 'lg:grid-cols-[repeat(2,minmax(130px,180px))_auto_1fr]' : 'lg:grid-cols-[repeat(3,minmax(130px,180px))_auto_1fr]'}`}>
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-gray-500 dark:text-gray-400">
                    Nome da {activeTab === 'campaigns' ? 'Campanha' : activeTab === 'adsets' ? 'Conjunto' : activeTab === 'ads' ? 'Anúncio' : 'Conta'}
                  </label>
                  <div className="relative w-full">
                    <input
                      type="text"
                      placeholder="Filtrar por nome"
                      value={filters.searchByTab[activeTab]}
                      onChange={(e) => handleSearchChange(e.target.value)}
                      className="px-3 py-1.5 pr-8 border border-gray-300 dark:border-gray-600 rounded-ds-md text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 dark:bg-gray-700 dark:text-white w-full min-w-0"
                    />
                    {filters.searchByTab[activeTab] && (
                      <button
                        type="button"
                        onClick={() => handleSearchChange('')}
                        aria-label="Limpar busca"
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Status não se aplica à aba Contas (ela ignora o filtro), então o campo só aparece nas demais. */}
                {activeTab !== 'accounts' && (
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-gray-500 dark:text-gray-400">
                      Status
                    </label>
                    <Select
                      value={filters.statusByTab[activeTab].join(',')}
                      onChange={(v) => handleStatusFilter(v ? v.split(',') : [])}
                      options={[
                        { value: '', label: 'Qualquer' },
                        { value: 'ACTIVE', label: 'Ativo' },
                        { value: 'PAUSED', label: 'Pausado' },
                        { value: 'SPENT', label: 'Veiculado' }
                      ]}
                    />
                  </div>
                )}

                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-gray-500 dark:text-gray-400">
                    Conta de Anúncio
                  </label>
                  <MultiSelect
                    value={filters.accountIds}
                    onChange={handleAccountFilter}
                    allLabel="Todas as Contas"
                    options={accounts.map((account) => ({ value: account.id, label: account.name }))}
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

                {/* Ícone de engrenagem (Personalizar Colunas) + botão Atualizar ficam dentro do
                    próprio card de filtros, junto dos dados que eles afetam — não no cabeçalho da
                    página (ver PageHeader), seguindo o padrão da referência da UTMify. O botão de
                    Ações em massa (BulkActionsMenu) segue o mesmo padrão — ao lado da engrenagem,
                    só aparece quando há seleção na aba atual — em vez de virar uma barra própria
                    dentro da tabela. */}
                <div className="flex items-center gap-2 sm:justify-end">
                  {activeTab === 'campaigns' && selectedCampaigns.size > 0 && (
                    <BulkActionsMenu
                      selectedCount={selectedCampaigns.size}
                      onActivate={() => handleBulkStatusUpdate('campaigns', 'ACTIVE')}
                      onDeactivate={() => handleBulkStatusUpdate('campaigns', 'PAUSED')}
                      filterActive={campaignsFilterToSelected}
                      onToggleFilter={() => setCampaignsFilterToSelected(prev => !prev)}
                    />
                  )}
                  {activeTab === 'adsets' && selectedAdSets.size > 0 && (
                    <BulkActionsMenu
                      selectedCount={selectedAdSets.size}
                      onActivate={() => handleBulkStatusUpdate('adsets', 'ACTIVE')}
                      onDeactivate={() => handleBulkStatusUpdate('adsets', 'PAUSED')}
                      filterActive={adSetsFilterToSelected}
                      onToggleFilter={() => setAdSetsFilterToSelected(prev => !prev)}
                      bidEligibleCount={selectedAdSetsEligibleForBid}
                      onBulkBidApply={(bidAmount) => handleBulkBidUpdate(Array.from(selectedAdSets), bidAmount)}
                    />
                  )}
                  {activationAllowed && (
                    <button
                      onClick={() => setActivationsOpen(true)}
                      title="Ativação agendada de campanhas"
                      aria-label="Ativação agendada de campanhas"
                      className="flex items-center justify-center p-2 text-gray-700 dark:text-gray-200 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-ds-md hover:bg-gray-50 dark:hover:bg-gray-700 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent transition-colors"
                    >
                      <Clock className="w-4 h-4 text-gray-500 dark:text-gray-400" />
                    </button>
                  )}
                  <CurrencySelector />
                  <MetaBusinessMetricsSelector
                    selectedMetricIds={selectedMetricIds}
                    onSave={handleMetricsChange}
                  />
                  <button
                    onClick={handleRefresh}
                    disabled={isRefreshing || isActiveTabLoading || isRateLimited}
                    title={isRateLimited ? `Limite de requisições da Meta atingido. Tente novamente em ${rateLimitCountdownSeconds}s.` : 'Atualizar'}
                    className="btn-primary flex items-center justify-center space-x-2 px-3 py-1.5 disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    <RefreshCw className={`w-4 h-4 ${(isRefreshing || isActiveTabLoading) ? 'animate-spin' : ''}`} />
                    <span className="hidden sm:inline">
                      {isRateLimited ? `Aguarde ${rateLimitCountdownSeconds}s` : 'Atualizar'}
                    </span>
                  </button>
                </div>
              </div>
              </div>
            </div>

            {/* Abas — os rótulos de Conjuntos/Anúncios mudam pra "... para N Campanha(s)/Conjunto(s)"
                quando há uma seleção ativa vinda da aba anterior, igual ao Gerenciador de Anúncios
                nativo (ver campanhaScopeLabel/adSetScopeLabel e o filtro em filteredAdSets/filteredAds). */}
            {/* flex-1 min-h-0: este card (abas + tabela) é o único bloco que deve crescer pra
                preencher o resto da primeira dobra — PageHeader/aviso/filtros acima têm altura
                fixa (natural do conteúdo). */}
            <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 flex-1 min-h-0 flex flex-col">
              <div className="border-b border-gray-200 dark:border-gray-700 flex-shrink-0">
                <nav className="flex items-center space-x-4 sm:space-x-8 px-4 sm:px-6 overflow-x-auto">
                  {[
                    { id: 'accounts', label: 'Contas', icon: AccountsIcon, selectedCount: 0, onClearSelection: undefined as (() => void) | undefined },
                    {
                      id: 'campaigns',
                      label: 'Campanhas',
                      icon: CampaignsIcon,
                      selectedCount: selectedCampaigns.size,
                      onClearSelection: () => setSelectedCampaigns(new Set())
                    },
                    {
                      id: 'adsets',
                      label: selectedCampaigns.size > 0
                        ? `Conjuntos de anúncios para ${selectedCampaigns.size} Campanha${selectedCampaigns.size === 1 ? '' : 's'}`
                        : 'Conjuntos',
                      icon: AdSetsIcon,
                      selectedCount: selectedAdSets.size,
                      onClearSelection: () => setSelectedAdSets(new Set())
                    },
                    {
                      id: 'ads',
                      label: selectedAdSets.size > 0
                        ? `Anúncios para ${selectedAdSets.size} Conjunto${selectedAdSets.size === 1 ? '' : 's'}`
                        : selectedCampaigns.size > 0
                          ? `Anúncios para ${selectedCampaigns.size} Campanha${selectedCampaigns.size === 1 ? '' : 's'}`
                          : 'Anúncios',
                      icon: AdsIcon,
                      selectedCount: 0,
                      onClearSelection: undefined as (() => void) | undefined
                    }
                  ].map((tab) => {
                    const Icon = tab.icon
                    const hasSelection = tab.selectedCount > 0
                    return (
                      <button
                        key={tab.id}
                        onClick={() => setActiveTab(tab.id as any)}
                        className={`py-4 px-1 border-b-2 font-medium text-sm flex items-center space-x-2 whitespace-nowrap flex-shrink-0 transition-colors ${
                          activeTab === tab.id || hasSelection
                            ? 'border-brand-500 text-gray-900 dark:text-white'
                            : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300 dark:text-gray-400 dark:hover:text-gray-300'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                        <span>{tab.label}</span>
                        {hasSelection && (
                          // Padrão nativo do Gerenciador de Anúncios da Meta: a aba de ORIGEM da
                          // seleção (ex.: "Campanhas" quando há campanhas selecionadas, cuja
                          // seleção filtra as abas seguintes) ganha um badge discreto "N Itens"
                          // com "×" pra limpar sem sair da aba atual — sem pintar a aba inteira,
                          // só o badge se destaca. "Itens" em vez de "selecionado(s)" pra ocupar
                          // menos espaço no badge, principalmente no mobile.
                          <span className="flex items-center gap-1 bg-brand-50 dark:bg-brand-500/10 text-brand-800 dark:text-brand-300 rounded-full pl-2 pr-0.5 py-0.5 text-xs font-semibold">
                            {tab.selectedCount} {tab.selectedCount === 1 ? 'Item' : 'Itens'}
                            <span
                              role="button"
                              title="Limpar seleção"
                              onClick={(e) => {
                                e.stopPropagation()
                                tab.onClearSelection?.()
                              }}
                              className="w-4 h-4 flex items-center justify-center rounded-full hover:bg-brand-100 dark:hover:bg-brand-500/20 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </span>
                          </span>
                        )}
                      </button>
                    )
                  })}
                </nav>
              </div>

              {/* Sem padding no topo nem nas laterais — a tabela encosta direto na barra de
                  abas e nas bordas do card, ganhando mais espaço horizontal pras colunas de
                  métrica (o scroll horizontal da própria tabela cuida do resto). flex-1 min-h-0
                  propaga a altura restante do card até a <Table/> de cada aba. */}
              <div className="flex-1 min-h-0 flex flex-col">
                {activeTab === 'accounts' && (
                  isLoadingAccounts && accounts.length === 0 ? (
                    <div className="flex-1 min-h-0 flex flex-col items-center justify-center">
                      <RefreshCw className="w-6 h-6 animate-spin text-brand-600 mb-3" />
                      <p className="text-gray-500 dark:text-gray-400 text-sm">Carregando contas...</p>
                    </div>
                  ) : (
                    <AccountsTable
                      accounts={displayAccounts}
                      metrics={metricsByTab.accounts}
                      showMetrics={true}
                    />
                  )
                )}

                {activeTab === 'campaigns' && (
                  isLoadingCampaigns && filteredCampaigns.length === 0 ? (
                    <div className="flex-1 min-h-0 flex flex-col items-center justify-center">
                      <RefreshCw className="w-6 h-6 animate-spin text-brand-600 mb-3" />
                      <p className="text-gray-500 dark:text-gray-400 text-sm">Carregando campanhas...</p>
                    </div>
                  ) : (
                    <CampaignsTable
                      campaigns={displayCampaigns}
                      changeSnapshots={campaignSnapshots}
                      selectedCampaigns={selectedCampaigns}
                      onSelectionChange={setSelectedCampaigns}
                      onStatusToggle={handleToggleStatus}
                      onBudgetUpdate={handleBudgetUpdate}
                      onNameUpdate={handleNameUpdate}
                      onBulkStatusUpdate={handleBulkStatusUpdate}
                      filterToSelectedOnly={campaignsFilterToSelected}
                      metrics={metricsByTab.campaigns}
                      showMetrics={true}
                    />
                  )
                )}
                
                {activeTab === 'adsets' && (
                  isLoadingAdSets && filteredAdSets.length === 0 ? (
                    <div className="flex-1 min-h-0 flex flex-col items-center justify-center">
                      <RefreshCw className="w-6 h-6 animate-spin text-brand-600 mb-3" />
                      <p className="text-gray-500 dark:text-gray-400 text-sm">Carregando conjuntos de anúncios...</p>
                    </div>
                  ) : (
                    <>
                    <AdSetsTable
                      adSets={displayAdSets}
                      changeSnapshots={adSetSnapshots}
                      selectedAdSets={selectedAdSets}
                      onSelectionChange={setSelectedAdSets}
                      onStatusToggle={handleToggleStatus}
                      onBudgetUpdate={handleBudgetUpdate}
                      onBidUpdate={handleBidUpdate}
                      onNameUpdate={handleNameUpdate}
                      onBulkStatusUpdate={handleBulkStatusUpdate}
                      filterToSelectedOnly={adSetsFilterToSelected}
                      metrics={metricsByTab.adsets}
                      showMetrics={true}
                    />
                    </>
                  )
                )}

                {activeTab === 'ads' && (
                  isLoadingAds && filteredAds.length === 0 ? (
                    <div className="flex-1 min-h-0 flex flex-col items-center justify-center">
                      <RefreshCw className="w-6 h-6 animate-spin text-brand-600 mb-3" />
                      <p className="text-gray-500 dark:text-gray-400 text-sm">Carregando anúncios...</p>
                    </div>
                  ) : (
                    <>
                    <AdsTable
                      ads={displayAds}
                      selectedAds={selectedAds}
                      onSelectionChange={setSelectedAds}
                      onStatusToggle={handleToggleStatus}
                      onNameUpdate={handleNameUpdate}
                      onBulkStatusUpdate={handleBulkStatusUpdate}
                      metrics={metricsByTab.ads}
                      showMetrics={true}
                    />
                    </>
                  )
                )}
              </div>
            </div>
          </motion.div>
        </main>
      </div>
      <CampaignActivationsModal
        open={activationsOpen}
        onClose={() => setActivationsOpen(false)}
        selectedCampaigns={campaigns
          .filter(c => selectedCampaigns.has(c.id))
          .map(c => ({ id: c.id, name: c.name, account_id: c.account_id }))}
      />
    </div>
  )
}
