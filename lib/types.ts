import type { ExtraMetrics } from './extra-metrics'

export interface FacebookAccount {
  id: string
  name: string
  businessManagerId: string
  businessManagerName: string
  status: 'active' | 'disabled' | 'pending'
  tokenStatus: 'valid' | 'expired' | 'invalid'
  pages: FacebookPage[]
  pixels: FacebookPixel[]
  // Informações do perfil do Facebook
  profileName?: string
  profileEmail?: string
  profileId?: string
  // Moeda da conta de anúncio (ex.: 'USD', 'BRL') — usada para converter métricas na exibição.
  currency?: string
  createdAt: string
  updatedAt: string
}

export interface FacebookPage {
  id: string
  name: string
  category: string
  accessToken: string
}

export interface FacebookPixel {
  id: string
  name: string
  code: string
}

export interface Campaign {
  id: string
  name: string
  objective: CampaignObjective
  adSetName: string
  targeting: Targeting
  budget: Budget
  scheduling: Scheduling
  adName: string
  creative: Creative
  destination: Destination
  pixelId: string
  status: 'draft' | 'active' | 'paused' | 'deleted'
  createdAt: string
  updatedAt: string
}

export type CampaignObjective = 
  | 'CONVERSIONS'
  | 'TRAFFIC'
  | 'REACH'
  | 'BRAND_AWARENESS'
  | 'VIDEO_VIEWS'
  | 'LEAD_GENERATION'

export interface Targeting {
  ageMin: number
  ageMax: number
  locations: string[]
  interests: string[]
  gender: 'all' | 'men' | 'women'
  customAudiences?: string[]
  lookalikeAudiences?: string[]
}

export interface Budget {
  amount: number
  currency: string
  type: 'daily' | 'lifetime'
}

export interface Scheduling {
  startDate: string
  endDate?: string
  timezone: string
}

export interface Creative {
  type: 'image' | 'video'
  url: string
  title: string
  description: string
}

export interface Destination {
  url: string
  utmSource: string
  utmMedium: string
  utmCampaign: string
}

export interface CampaignClone {
  id?: string
  originalCampaignId: string
  newCampaignId?: string
  accountId?: string
  accountName?: string
  status: 'pending' | 'success' | 'failed' | 'review'
  facebookCampaignId?: string
  error?: string
  createdAt?: string
  updatedAt?: string
}

export interface Template {
  id: string
  name: string
  description: string
  campaign: Campaign
  isPublic: boolean
  createdAt: string
  updatedAt: string
}

export interface User {
  id: string
  email: string
  name: string
  avatar?: string
  facebookAccessToken?: string
  facebookUserId?: string
  createdAt: string
  updatedAt: string
}

// ===== TIPOS PARA META BUSINESS VIEW =====

export interface MetaAccount extends Partial<ExtraMetrics> {
  id: string
  name: string
  account_currency: string
  // Vem do objeto Ad Account (não do /insights) — 1 = ACTIVE, qualquer outro valor = restrita
  // (DISABLED/UNSETTLED/PENDING_*/CLOSED etc.). Ver app/api/meta-business/accounts/route.ts.
  account_status?: number | null
  date_start: string
  date_stop: string
  created_time: string
  updated_time: string
  
  // Métricas básicas (disponíveis em todos os níveis)
  spend: number
  impressions: number
  clicks: number
  reach: number
  frequency: number
  
  // Métricas de custo (disponíveis em todos os níveis)
  cpc: number
  ctr: number
  cpm: number
  cost_per_unique_click: number
  cost_per_unique_inline_link_click: number
  
  // Métricas de engajamento (disponíveis em todos os níveis)
  inline_link_clicks: number
  inline_link_click_ctr: number
  inline_post_engagement: number
  
  // Métricas únicas (disponíveis em todos os níveis)
  unique_clicks: number
  unique_inline_link_clicks: number
  unique_inline_link_click_ctr: number
  unique_ctr: number
  results: number
  
  // Métricas de vídeo (apenas as válidas na API de Insights)
  video_play_actions: number
  video_p25_watched_actions: number
  video_p50_watched_actions: number
  video_p75_watched_actions: number
  // Metricas personalizadas de funil de video (Hook/Body/CTA) - calculadas pelo vmetrics a
  // partir dos campos nativos acima, nao existem prontas na API de Insights da Meta.
  video_views_3s: number
  video_hook_rate: number
  video_hook_retention: number
  video_hook_play_rate: number
  video_body_retention: number
  video_body_conversion: number
  video_cta_rate: number
  video_p95_watched_actions: number
  video_p100_watched_actions: number
  video_time_watched_actions: number
  
  // Métricas específicas de contas (level=account)
  cost_per_conversion: number
  cost_per_initiate_checkout: number
  initiate_checkout: number
  cost_per_action_type: number
  cost_per_inline_link_click: number
  cost_per_landing_page_view: number
  purchase_roas: number
  landing_page_view: number
  cost_per_ad_click: number
  cost_per_outbound_click: number
  cost_per_unique_outbound_click: number
  cost_per_thruplay: number
  cost_per_15_sec_video_view: number
  cost_per_2_sec_continuous_video_view: number
  conversions: number
  conversion_values: number
  conversion_rate_ranking: string | null
  quality_ranking: string | null
  engagement_rate_ranking: string | null
  actions: number

  // Métricas de vídeo detalhadas
  videoMetrics?: VideoMetrics
}

export interface MetaCampaign extends Partial<ExtraMetrics> {
  id: string
  name: string
  objective: string
  status: 'ACTIVE' | 'PAUSED' | 'ARCHIVED'
  effective_status: 'ACTIVE' | 'PAUSED' | 'ARCHIVED' | 'CAMPAIGN_PAUSED' | 'CAMPAIGN_ARCHIVED'
  daily_budget?: number
  lifetime_budget?: number
  // Preenchidos só na exibição (ver lib/display-currency.ts): moeda da conta e os valores EDITÁVEIS
  // na moeda nativa — os campos monetários acima podem estar convertidos para a moeda exibida.
  original_currency?: string
  native_daily_budget?: number
  native_lifetime_budget?: number
  native_bid_amount?: number
  budget_type: 'daily' | 'lifetime'
  advantage_campaign_budget: boolean
  created_time: string
  updated_time: string
  account_id: string
  account_name: string
  
  // Métricas básicas
  spend: number
  impressions: number
  clicks: number
  reach: number
  frequency: number
  
  // Métricas de custo
  cpc: number
  ctr: number
  cpm: number
  cost_per_conversion: number
  cost_per_initiate_checkout: number
  initiate_checkout: number
  cost_per_action_type: number
  cost_per_inline_link_click: number
  cost_per_unique_click: number
  cost_per_unique_inline_link_click: number
  cost_per_landing_page_view: number
  purchase_roas: number
  landing_page_view: number
  
  // Métricas de engajamento (apenas as válidas)
  inline_link_clicks: number
  inline_link_click_ctr: number
  inline_post_engagement: number
  
  // Métricas de conversão
  conversions: number
  conversion_values: number
  results: number
  conversion_rate_ranking: string | null

  // Métricas de vídeo (disponíveis em todos os níveis)
  video_play_actions: number
  video_p25_watched_actions: number
  video_p50_watched_actions: number
  video_p75_watched_actions: number
  // Metricas personalizadas de funil de video (Hook/Body/CTA) - calculadas pelo vmetrics a
  // partir dos campos nativos acima, nao existem prontas na API de Insights da Meta.
  video_views_3s: number
  video_hook_rate: number
  video_hook_retention: number
  video_hook_play_rate: number
  video_body_retention: number
  video_body_conversion: number
  video_cta_rate: number
  video_p95_watched_actions: number
  video_p100_watched_actions: number

  // Métricas de qualidade
  quality_ranking: string | null
  engagement_rate_ranking: string | null
  
  // Métricas de ações (apenas as válidas)
  actions: number
  
  // Métricas de alcance e frequência (apenas as válidas)
  unique_clicks: number
  unique_inline_link_clicks: number
  unique_inline_link_click_ctr: number
  unique_ctr: number
  
  // Métricas de vídeo detalhadas
  videoMetrics?: VideoMetrics
}

export interface MetaAdSet extends Partial<ExtraMetrics> {
  id: string
  // Mesmo valor de `id`, exposto com nome próprio pra ser a coluna opcional "ID do Conjunto"
  // (lib/metrics-config.ts) sem tratamento especial na tabela/ordenação. Nos anúncios, `adset_id`
  // já existe como referência real ao conjunto pai (ver MetaAd).
  adset_id?: string
  name: string
  campaign_id: string
  campaign_name: string
  campaign_advantage_budget: boolean // Se a campanha pai usa CBO
  status: 'ACTIVE' | 'PAUSED' | 'ARCHIVED'
  effective_status: 'ACTIVE' | 'PAUSED' | 'ARCHIVED' | 'CAMPAIGN_PAUSED' | 'CAMPAIGN_ARCHIVED'
  daily_budget?: number
  lifetime_budget?: number
  // Preenchidos só na exibição (ver lib/display-currency.ts): moeda da conta e os valores EDITÁVEIS
  // na moeda nativa — os campos monetários acima podem estar convertidos para a moeda exibida.
  original_currency?: string
  native_daily_budget?: number
  native_lifetime_budget?: number
  native_bid_amount?: number
  budget_type: 'daily' | 'lifetime'
  bid_amount?: number
  // Estratégia de lance do conjunto — só COST_CAP e LOWEST_COST_WITH_BID_CAP usam bid_amount
  // como um limite de lance editável (ver BidEditor.tsx); LOWEST_COST_WITHOUT_CAP é lance
  // automático (sem limite) e LOWEST_COST_WITH_MIN_ROAS usa bid_constraints, não bid_amount.
  bid_strategy?: 'LOWEST_COST_WITHOUT_CAP' | 'LOWEST_COST_WITH_BID_CAP' | 'COST_CAP' | 'LOWEST_COST_WITH_MIN_ROAS'
  targeting: {
    age_min: number
    age_max: number
    geo_locations: {
      countries: string[]
    }
    interests?: string[]
    genders?: number[]
  }
  spend: number
  impressions: number
  clicks: number
  cpc: number
  ctr: number
  cost_per_unique_click: number
  cost_per_unique_inline_link_click: number
  cost_per_conversion: number
  cost_per_initiate_checkout: number
  initiate_checkout: number
  cost_per_inline_link_click: number
  cost_per_landing_page_view: number
  purchase_roas: number
  landing_page_view: number
  
  // Métricas de engajamento
  inline_link_clicks: number
  inline_link_click_ctr: number
  inline_post_engagement: number
  
  // Métricas de alcance e frequência
  unique_clicks: number
  unique_inline_link_clicks: number
  unique_inline_link_click_ctr: number
  unique_ctr: number
  results: number
  conversions: number
  conversion_values: number
  
  // Métricas de vídeo (apenas as válidas na API de Insights)
  video_play_actions: number
  video_play_curve_actions: number
  
  // Métricas de vídeo - Porcentagem de visualização
  video_p25_watched_actions: number
  video_p50_watched_actions: number
  video_p75_watched_actions: number
  // Metricas personalizadas de funil de video (Hook/Body/CTA) - calculadas pelo vmetrics a
  // partir dos campos nativos acima, nao existem prontas na API de Insights da Meta.
  video_views_3s: number
  video_hook_rate: number
  video_hook_retention: number
  video_hook_play_rate: number
  video_body_retention: number
  video_body_conversion: number
  video_cta_rate: number
  video_p95_watched_actions: number
  video_p100_watched_actions: number
  
  // Métricas de vídeo - Tempo
  video_30_sec_watched_actions: number
  video_avg_time_watched_actions: number

  // Métricas de vídeo detalhadas
  videoMetrics?: VideoMetrics
  
  created_time: string
  updated_time: string
  account_id: string
  account_name: string
}

export interface MetaAd extends Partial<ExtraMetrics> {
  id: string
  // Mesmo valor de `id`, exposto com nome próprio pra poder ser a coluna opcional "ID do Anúncio"
  // (lib/metrics-config.ts) sem tratamento especial na tabela/ordenação.
  ad_id?: string
  // true = criativo é imagem (não vídeo): as colunas de vídeo mostram "-" em vez de 0 (lib/metric-display.ts).
  is_image_ad?: boolean
  name: string
  adset_id: string
  adset_name: string
  campaign_id: string
  campaign_name: string
  status: 'ACTIVE' | 'PAUSED' | 'ARCHIVED'
  effective_status: 'ACTIVE' | 'PAUSED' | 'ARCHIVED' | 'CAMPAIGN_PAUSED' | 'CAMPAIGN_ARCHIVED'
  creative: {
    id: string
    name: string
    thumbnail_url?: string
    object_story_spec?: any
  }
  spend: number
  impressions: number
  clicks: number
  cpc: number
  ctr: number
  cost_per_unique_click: number
  cost_per_unique_inline_link_click: number
  cost_per_conversion: number
  cost_per_initiate_checkout: number
  initiate_checkout: number
  cost_per_inline_link_click: number
  cost_per_landing_page_view: number
  purchase_roas: number
  landing_page_view: number
  
  // Métricas de engajamento
  inline_link_clicks: number
  inline_link_click_ctr: number
  inline_post_engagement: number
  
  // Métricas de alcance e frequência
  unique_clicks: number
  unique_inline_link_clicks: number
  unique_inline_link_click_ctr: number
  unique_ctr: number
  results: number
  conversions: number
  conversion_values: number
  
  // Métricas de vídeo (apenas as válidas na API de Insights)
  video_play_actions: number
  video_play_curve_actions: number
  
  // Métricas de vídeo - Porcentagem de visualização
  video_p25_watched_actions: number
  video_p50_watched_actions: number
  video_p75_watched_actions: number
  // Metricas personalizadas de funil de video (Hook/Body/CTA) - calculadas pelo vmetrics a
  // partir dos campos nativos acima, nao existem prontas na API de Insights da Meta.
  video_views_3s: number
  video_hook_rate: number
  video_hook_retention: number
  video_hook_play_rate: number
  video_body_retention: number
  video_body_conversion: number
  video_cta_rate: number
  video_p95_watched_actions: number
  video_p100_watched_actions: number
  
  // Métricas de vídeo - Tempo
  video_30_sec_watched_actions: number
  video_avg_time_watched_actions: number

  // Métricas de vídeo detalhadas
  videoMetrics?: VideoMetrics
  
  created_time: string
  updated_time: string
  account_id: string
  account_name: string
}
// Adicionar após a interface MetaAd

export interface VideoMetrics {
  video_views: number
  video_views_25: number
  video_views_50: number
  video_views_75: number
  video_views_95: number
  video_views_100: number
  
  // KPIs Calculados
  holdRate: number
  bodyConversion: number
  bodyRetention: number
  ctaRate: number
  hookPlayRate: number
}

export interface MetaInsights {
  campaign_id?: string
  adset_id?: string
  ad_id?: string
  impressions: number
  clicks: number
  spend: number
  reach?: number
  frequency?: number
  cpm?: number
  cpc: number
  ctr: number
  conversions?: number
  cost_per_conversion?: number
  inline_link_clicks?: number
  inline_post_engagement?: number
  date_start: string
  date_stop: string
}

export interface MetaBusinessFilters {
  status: string[]
  search: string
  accountIds: string[]
}

export interface MetaBusinessStats {
  totalSpend: number
  totalImpressions: number
  totalClicks: number
  averageCpc: number
  averageCtr: number
  totalCampaigns: number
  totalAdSets: number
  totalAds: number
  activeCampaigns: number
  activeAdSets: number
  activeAds: number
} 