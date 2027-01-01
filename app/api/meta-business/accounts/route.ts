import { NextRequest, NextResponse } from 'next/server'
import { FacebookBatchAPI } from '@/lib/facebook-batch-api'
import { cache } from '@/lib/cache'
import {
  getRateLimitBlock,
  setRateLimitBlock,
  isRateLimitErrorBody,
  saveLastGood,
  getLastGood,
  retryAfterSecondsFor
} from '@/lib/meta-rate-limit'
import { resolveMetaAccessToken } from '@/lib/meta-connections'
import { getAuthenticatedUserId } from '@/lib/supabase/server'

const facebookBatchAPI = new FacebookBatchAPI()

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const accountId = searchParams.get('accountId') || searchParams.get('account_id')
    const datePreset = searchParams.get('datePreset') || searchParams.get('date_preset') || 'last_7d'
    const since = searchParams.get('since')
    const until = searchParams.get('until')
    // Ver comentário equivalente em app/api/meta-business/campaigns/route.ts.
    const userId = await getAuthenticatedUserId()
    if (!userId) {
      return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })
    }
    const accessToken = await resolveMetaAccessToken(request.cookies.get('fb_access_token')?.value, accountId, userId)

    if (!accessToken) {
      return NextResponse.json(
        { error: 'Access token is required' },
        { status: 401 }
      )
    }

    if (!accountId) {
      return NextResponse.json(
        { error: 'Account ID is required' },
        { status: 400 }
      )
    }

    // Cache de TTL fixo (lib/cache.ts) removido: servia respostas de até 15 min atrás mesmo
    // depois de uma escrita (status/orçamento) ter mudado o dado real na Meta, sem nenhuma
    // invalidação — ver claude/meta-api-reference.md / estado-integracao-facebook.md no projeto.
    // Sempre busca ao vivo agora; lib/meta-rate-limit.ts (bloqueio por conta + fallback
    // last-good) continua protegendo contra estouro de rate limit.
    const cacheKey = cache.generateKey('accounts', { accountId, datePreset, since, until })

    // Se essa conta acabou de bater no limite de requisições da Meta, não tentar de novo agora —
    // a própria doc da Meta recomenda parar de chamar, já que insistir só aumenta o bloqueio.
    // Servimos o último resultado bom conhecido (se houver) para a tela não ficar vazia.
    const existingBlock = getRateLimitBlock(accountId)
    if (existingBlock) {
      const stale = getLastGood<any>(cacheKey)
      return NextResponse.json(
        {
          ...(stale?.data || { accounts: [], totalAccounts: 0, summary: {} }),
          rateLimited: true,
          retryAfterSeconds: retryAfterSecondsFor(accountId),
          message: 'Limite de requisições da Meta atingido para esta conta. Aguarde antes de tentar novamente.'
        },
        { status: 429 }
      )
    }

    try {
      console.log('🚀 Iniciando busca de insights da conta com Batch Requests')

      // PASSO 1: Buscar insights da conta usando batch request
      const accountInsightsBatch = facebookBatchAPI.createAccountInsightsBatch(accountId, datePreset, since || undefined, until || undefined)
      const { responses: accountInsightsResponses, estimatedWaitMinutes } = await facebookBatchAPI.makeBatchRequest(accountInsightsBatch, accessToken)

      if (accountInsightsResponses[0].code !== 200) {
        const errorData = JSON.parse(accountInsightsResponses[0].body || '{}')
        console.error('❌ Erro ao buscar insights da conta:', errorData)

        if (isRateLimitErrorBody(errorData)) {
          setRateLimitBlock(accountId, estimatedWaitMinutes, errorData.error?.message || 'Rate limit da Meta')
          const stale = getLastGood<any>(cacheKey)
          return NextResponse.json(
            {
              ...(stale?.data || { accounts: [], totalAccounts: 0, summary: {} }),
              rateLimited: true,
              retryAfterSeconds: retryAfterSecondsFor(accountId),
              message: 'Limite de requisições da Meta atingido para esta conta. Aguarde antes de tentar novamente.'
            },
            { status: 429 }
          )
        }

        return NextResponse.json(
          { error: errorData.error?.message || 'Failed to fetch account insights' },
          { status: 400 }
        )
      }

      const accountInsightsData = JSON.parse(accountInsightsResponses[0].body || '{}')
      
      if (!accountInsightsData.data || accountInsightsData.data.length === 0) {
        console.log('⚠️ Nenhum dado de insights encontrado para a conta')
        return NextResponse.json({
          accounts: [],
          totalAccounts: 0,
          summary: {
            totalSpend: 0,
            totalImpressions: 0,
            totalClicks: 0,
            totalReach: 0,
            averageFrequency: 0,
            averageCPM: 0,
            averageCPC: 0,
            averageCTR: 0
          }
        })
      }

      // Processar insights da conta
      const insights = accountInsightsData.data[0]

      // Debug: Log dos dados completos da API
      console.log(`🔍 Conta ${accountId} - Dados completos da API:`, JSON.stringify(insights, null, 2))

      // Segundo item do mesmo batch (ver createAccountInsightsBatch) — account_status vem do
      // objeto Ad Account, não do /insights. Enum oficial da Meta: 1=ACTIVE, 2=DISABLED,
      // 3=UNSETTLED, 7=PENDING_RISK_REVIEW, 8=PENDING_SETTLEMENT, 9=IN_GRACE_PERIOD,
      // 100=PENDING_CLOSURE, 101=CLOSED. Segue o mesmo critério binário já usado em
      // lib/facebook-api.ts (mapAccountStatus): só 1 é "ativa", qualquer outro valor é tratado
      // como restrita/indisponível para veicular anúncios.
      let accountStatus: number | null = null
      if (accountInsightsResponses[1]?.code === 200) {
        try {
          const accountFieldsData = JSON.parse(accountInsightsResponses[1].body || '{}')
          accountStatus = typeof accountFieldsData.account_status === 'number' ? accountFieldsData.account_status : null
        } catch (e) {
          console.warn('⚠️ Erro ao parsear account_status:', e)
        }
      }

      // Criar objeto da conta com insights
      // Valores brutos usados nas metricas de funil de video (Hook/Body/CTA) abaixo, calculados
      // uma vez aqui porque accountData e um unico objeto literal (nao ha um estagio
      // intermediario "insights" separado como em campaigns/adsets/ads route.ts).
      const accImpressionsForVideoFunnel = parseInt(insights.impressions || '0')
      const accVideoPlayActionsForVideoFunnel = processVideoMetric(insights.video_play_actions)
      const accVideoP75ForVideoFunnel = processVideoMetric(insights.video_p75_watched_actions)
      const accInlineLinkClicksForVideoFunnel = parseInt(insights.inline_link_clicks || '0')
      const accVideoViews3sForVideoFunnel = extractAccountActionTypeValue(insights.actions, 'video_view')
      const accConversionsForVideoFunnel = extractAccountActionTypeValue(insights.actions, 'purchase')

      const accountData = {
        id: accountId,
        name: insights.account_name || 'Facebook Account',
        account_status: accountStatus,
        
        // Métricas básicas (disponíveis em todos os níveis)
        spend: parseFloat(insights.spend || '0'),
        impressions: parseInt(insights.impressions || '0'),
        clicks: parseInt(insights.clicks || '0'),
        reach: parseInt(insights.reach || '0'),
        frequency: parseFloat(insights.frequency || '0'),
        
        // Métricas de custo (disponíveis em todos os níveis)
        cpm: parseFloat(insights.cpm || '0'),
        cpc: parseFloat(insights.cpc || '0'),
        ctr: parseFloat(insights.ctr || '0'),
        cost_per_unique_click: parseFloat(insights.cost_per_unique_click || '0'),
        cost_per_unique_inline_link_click: parseFloat(insights.cost_per_unique_inline_link_click || '0'),
        
        // Métricas de engajamento (disponíveis em todos os níveis)
        inline_link_clicks: parseInt(insights.inline_link_clicks || '0'),
        inline_link_click_ctr: parseFloat(insights.inline_link_click_ctr || '0'),
        inline_post_engagement: parseInt(insights.inline_post_engagement || '0'),
        
        // Métricas únicas (disponíveis em todos os níveis)
        unique_clicks: parseInt(insights.unique_clicks || '0'),
        unique_inline_link_clicks: parseInt(insights.unique_inline_link_clicks || '0'),
        unique_inline_link_click_ctr: parseFloat(insights.unique_inline_link_click_ctr || '0'),
        unique_ctr: parseFloat(insights.unique_ctr || '0'),
        
        // Métricas de vídeo (disponíveis em todos os níveis)
        video_play_actions: processVideoMetric(insights.video_play_actions),
        video_p25_watched_actions: processVideoMetric(insights.video_p25_watched_actions),
        video_p50_watched_actions: processVideoMetric(insights.video_p50_watched_actions),
        video_p75_watched_actions: processVideoMetric(insights.video_p75_watched_actions),
        video_p95_watched_actions: processVideoMetric(insights.video_p95_watched_actions),
        video_p100_watched_actions: processVideoMetric(insights.video_p100_watched_actions),
        video_time_watched_actions: processVideoMetric(insights.video_time_watched_actions),
        
        // Métricas de funil de vídeo (Hook/Body/CTA) — ver lib/metrics-config.ts. Calculadas a
        // partir dos campos brutos acima; não existem prontas na Ads Insights API. Como este
        // objeto é montado numa única etapa (diferente de campaigns/adsets/ads), os valores
        // brutos usados nas razões são recalculados aqui em variáveis locais antes do literal,
        // já que não dá pra referenciar uma propriedade irmã (`accountData.impressions`)
        // enquanto o próprio `accountData` ainda está sendo construído.
        video_views_3s: accVideoViews3sForVideoFunnel,
        video_hook_rate: accImpressionsForVideoFunnel > 0 ? (accVideoViews3sForVideoFunnel / accImpressionsForVideoFunnel) * 100 : 0,
        video_hook_retention: accVideoPlayActionsForVideoFunnel > 0 ? (accVideoViews3sForVideoFunnel / accVideoPlayActionsForVideoFunnel) * 100 : 0,
        video_hook_play_rate: accImpressionsForVideoFunnel > 0 ? (accVideoPlayActionsForVideoFunnel / accImpressionsForVideoFunnel) * 100 : 0,
        video_body_retention: accVideoPlayActionsForVideoFunnel > 0 ? (accVideoP75ForVideoFunnel / accVideoPlayActionsForVideoFunnel) * 100 : 0,
        video_body_conversion: accVideoP75ForVideoFunnel > 0 ? (accConversionsForVideoFunnel / accVideoP75ForVideoFunnel) * 100 : 0,
        video_cta_rate: accVideoP75ForVideoFunnel > 0 ? (accInlineLinkClicksForVideoFunnel / accVideoP75ForVideoFunnel) * 100 : 0,
        
        // Métricas específicas de contas (level=account)
        // `cost_per_conversion` também não é campo próprio da API (mesmo caso de
        // `cost_per_landing_page_view` acima) — deriva de cost_per_action_type + 'purchase'.
        cost_per_conversion: extractAccountActionTypeValue(insights.cost_per_action_type, 'purchase'),
        cost_per_initiate_checkout: extractAccountActionTypeValue(insights.cost_per_action_type, 'initiate_checkout'),
        initiate_checkout: extractAccountActionTypeValue(insights.actions, 'initiate_checkout'),
        results: processResultsMetric(insights.results),
        cost_per_action_type: parseFloat(insights.cost_per_action_type || '0'),
        cost_per_inline_link_click: parseFloat(insights.cost_per_inline_link_click || '0'),
        // `cost_per_landing_page_view` não é um campo próprio da Ads Insights API (confirmado
        // contra o enum oficial do SDK) — "Visualização da Página de Destino" é um action_type
        // dentro de `actions`/`cost_per_action_type`, igual a `initiate_checkout`/`purchase`.
        cost_per_landing_page_view: extractAccountActionTypeValue(insights.cost_per_action_type, 'landing_page_view'),
        purchase_roas: extractAccountActionTypeValue(insights.purchase_roas, 'purchase'),
        landing_page_view: extractAccountActionTypeValue(insights.actions, 'landing_page_view'),
        cost_per_ad_click: parseFloat(insights.cost_per_ad_click || '0'),
        cost_per_outbound_click: parseFloat(insights.cost_per_outbound_click || '0'),
        cost_per_unique_outbound_click: parseFloat(insights.cost_per_unique_outbound_click || '0'),
        cost_per_thruplay: parseFloat(insights.cost_per_thruplay || '0'),
        cost_per_15_sec_video_view: parseFloat(insights.cost_per_15_sec_video_view || '0'),
        cost_per_2_sec_continuous_video_view: parseFloat(insights.cost_per_2_sec_continuous_video_view || '0'),
        // `conversions`/`conversion_values` são list<AdsActionStats> na API, não valores
        // escalares — `parseInt`/`parseFloat` direto num array sempre resultava em 0/NaN, e por
        // isso "Conversões"/"Valor das Conversões" nunca apareciam certos na aba Contas. Corrigido
        // pra somar a lista quando presente (só vem preenchida com Conversão Personalizada
        // configurada), com fallback pro action_type de compra em actions/action_values — ver
        // mesmo raciocínio em app/api/meta-business/campaigns/route.ts.
        // Compras (omni_purchase); `conversions` da API traz eventos de contato, não compras.
        conversions: extractAccountActionTypeValue(insights.actions, 'purchase'),
        conversion_values: sumActionStats(insights.conversion_values) || extractAccountActionTypeValue(insights.action_values, 'purchase'),
        conversion_rate_ranking: parseFloat(insights.conversion_rate_ranking || '0'),
        quality_ranking: parseFloat(insights.quality_ranking || '0'),
        engagement_rate_ranking: parseFloat(insights.engagement_rate_ranking || '0'),
        actions: Array.isArray(insights.actions) ? insights.actions.length : parseInt(insights.actions || '0'),
        
        // Informações da conta
        account_currency: insights.account_currency || 'USD',
        date_start: insights.date_start,
        date_stop: insights.date_stop,
        created_time: new Date().toISOString(),
        updated_time: new Date().toISOString()
      }

      // Calcular resumo
      const summary = {
        totalSpend: accountData.spend,
        totalImpressions: accountData.impressions,
        totalClicks: accountData.clicks,
        totalReach: accountData.reach,
        averageFrequency: accountData.frequency,
        averageCPM: accountData.cpm,
        averageCPC: accountData.cpc,
        averageCTR: accountData.ctr,
        totalConversions: accountData.conversions,
        totalConversionValue: accountData.conversion_values
      }

      const result = {
        accounts: [accountData],
        totalAccounts: 1,
        summary
      }

      saveLastGood(cacheKey, result)

      console.log(`✅ Insights da conta processados com sucesso`)
      return NextResponse.json(result)

    } catch (error) {
      console.error('❌ Erro ao processar insights da conta:', error)
      return NextResponse.json(
        { error: 'Failed to process account insights' },
        { status: 500 }
      )
    }

  } catch (error) {
    console.error('❌ Erro geral na rota de accounts:', error)
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    )
  }
}

// Função auxiliar para processar métricas de resultados (estrutura real da API) — mesma lógica
// usada em app/api/meta-business/campaigns/route.ts.
function processResultsMetric(resultsMetric: any): number {
  if (!resultsMetric) return 0

  if (Array.isArray(resultsMetric)) {
    return resultsMetric.reduce((total, result) => {
      if (result.values && Array.isArray(result.values)) {
        const resultValue = result.values.reduce((sum: number, valueObj: any) => sum + parseInt(valueObj.value || '0'), 0)
        return total + resultValue
      }
      return total
    }, 0)
  }

  return parseInt(resultsMetric.toString() || '0')
}

// Função para processar métricas de vídeo
function processVideoMetric(videoMetric: any): number {
  if (!videoMetric) return 0

  if (Array.isArray(videoMetric) && videoMetric.length > 0) {
    return parseInt(videoMetric[0].value || '0')
  }

  return parseInt(videoMetric || '0')
}

// Mesmas variantes de nome que o Meta usa pra reportar o mesmo evento de conversão dependendo
// da origem do sinal (pixel, App Events, Conversions API, agregado "omni") — ver comentário
// equivalente em app/api/meta-business/campaigns/route.ts.
const ACCOUNT_ACTION_TYPE_PRIORITY: Record<string, string[]> = {
  purchase: [
    'omni_purchase',
    'onsite_web_purchase',
    'onsite_web_app_purchase',
    'offsite_conversion.fb_pixel_purchase',
    'web_in_store_purchase',
    'web_app_in_store_purchase',
    'purchase',
  ],
  landing_page_view: [
    'omni_landing_page_view',
    'onsite_web_landing_page_view',
    'offsite_conversion.fb_pixel_landing_page_view',
    'landing_page_view',
  ],
  initiate_checkout: [
    'omni_initiated_checkout',
    'onsite_web_initiate_checkout',
    'offsite_conversion.fb_pixel_initiate_checkout',
    'initiate_checkout',
  ],
}

// Soma todos os itens de uma lista AdsActionStats (`conversions`/`conversion_values`) — usado só
// quando o campo nativo realmente veio como array (ele só é populado quando a conta tem uma
// Conversão Personalizada configurada).
function sumActionStats(metric: any): number {
  if (!metric) return 0
  if (Array.isArray(metric)) {
    return metric.reduce((total, action) => total + parseFloat(action.value || '0'), 0)
  }
  return parseFloat(metric.toString() || '0')
}

// Busca o valor de um action_type específico (ex.: "purchase") dentro de `actions`/`action_values`
// — usado como fallback quando `conversions`/`conversion_values` vêm vazios, em vez de somar a
// lista inteira (que misturaria eventos de funil como initiate_checkout, add_to_cart etc.).
function extractAccountActionTypeValue(actionsMetric: any, actionTypeKey: string): number {
  if (!actionsMetric || !Array.isArray(actionsMetric)) return 0
  const candidates = ACCOUNT_ACTION_TYPE_PRIORITY[actionTypeKey] || [actionTypeKey]
  for (const candidateType of candidates) {
    const action = actionsMetric.find((item: any) => item.action_type === candidateType)
    if (action) return parseFloat(action.value || '0')
  }
  return 0
}
