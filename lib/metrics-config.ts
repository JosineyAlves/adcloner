// Métricas nativas da Meta Insights API - apenas métricas oficialmente suportadas

export interface MetricConfig {
  id: string
  label: string
  description: string
  type: 'number' | 'currency' | 'percentage' | 'text'
  visible: boolean
  order: number
  category: 'basic' | 'cost' | 'engagement' | 'video' | 'reach' | 'frequency' | 'funnel' | 'messaging'
}

// Métricas nativas da Meta Insights API organizadas por categoria
export const ALL_METRICS: MetricConfig[] = [
  // === MÉTRICAS BÁSICAS (Sempre visíveis) ===
  {
    id: 'impressions',
    label: 'Impressões',
    description: 'Quantas vezes o anúncio apareceu na tela, contando repetições para a mesma pessoa.',
    type: 'number',
    visible: true,
    order: 1,
    category: 'basic'
  },
  {
    id: 'clicks',
    label: 'Cliques (todos)',
    description: 'Todos os cliques no anúncio, de qualquer tipo (link, perfil, curtir, expandir etc.). Para os cliques que levam à página, use Cliques no Link.',
    type: 'number',
    visible: false,
    order: 2,
    category: 'basic'
  },
  {
    id: 'spend',
    label: 'Gasto',
    description: 'Quanto já foi gasto em anúncios no período.',
    type: 'currency',
    visible: true,
    order: 2,
    category: 'basic'
  },

  // === MÉTRICAS DE CUSTO ===
  {
    id: 'cpc',
    label: 'CPC (todos)',
    description: 'Quanto custa cada clique no anúncio, de qualquer tipo.',
    type: 'currency',
    visible: false,
    order: 4,
    category: 'cost'
  },
  {
    id: 'ctr',
    label: 'CTR (todos)',
    description: 'De cada 100 impressões, quantas viraram clique de qualquer tipo.',
    type: 'percentage',
    visible: false,
    order: 5,
    category: 'cost'
  },
  {
    id: 'cpm',
    label: 'CPM',
    description: 'Quanto você paga a cada mil impressões. Mede o custo de aparecer; sobe quando o público está disputado.',
    type: 'currency',
    visible: true,
    order: 10,
    category: 'cost'
  },
  {
    id: 'cost_per_inline_link_click',
    label: 'CPC (custo por clique no link)',
    description: 'Quanto custa cada clique no link do anúncio, o que leva à página.',
    type: 'currency',
    visible: true,
    order: 9,
    category: 'cost'
  },
  {
    id: 'cost_per_conversion',
    label: 'Custo por Conversão',
    description: 'Quanto custa cada compra.',
    type: 'currency',
    visible: true,
    order: 4,
    category: 'cost'
  },
  {
    id: 'cost_per_initiate_checkout',
    label: 'Custo por Início de Checkout',
    description: 'Quanto custa cada pessoa que chegou ao checkout.',
    type: 'currency',
    visible: true,
    order: 7,
    category: 'cost'
  },
  {
    id: 'initiate_checkout',
    label: 'Inícios de Checkout',
    description: 'Quantas pessoas começaram o checkout, ou seja, abriram a página de pagamento.',
    type: 'number',
    visible: true,
    order: 6,
    category: 'cost'
  },
  {
    id: 'conversions',
    label: 'Conversões',
    description: 'Quantidade de compras atribuídas pela Meta ao anúncio.',
    type: 'number',
    visible: true,
    order: 3,
    category: 'cost'
  },
  {
    id: 'conversion_values',
    label: 'Valor das Conversões',
    description: 'Valor total das compras atribuídas pela Meta. É o faturamento do anúncio.',
    type: 'currency',
    visible: true,
    order: 5,
    category: 'cost'
  },
  {
    id: 'results',
    label: 'Resultados',
    description: 'Resultado que a Meta conta conforme o objetivo da campanha (compras, leads, mensagens etc.), igual à coluna Resultados do Gerenciador.',
    type: 'number',
    visible: false,
    order: 15,
    category: 'cost'
  },
  {
    id: 'profit',
    label: 'Lucro',
    description: 'Quanto sobrou depois dos anúncios: o faturamento atribuído pela Meta menos o gasto. Não desconta taxas, impostos nem custo do produto.',
    type: 'currency',
    visible: false,
    order: 26,
    category: 'cost'
  },
  {
    id: 'purchase_roas',
    label: 'ROAS de Compra',
    description: 'Quanto você faturou para cada 1 gasto em anúncios. Acima de 1, o anúncio se pagou; abaixo de 1, deu prejuízo.',
    type: 'number',
    visible: false,
    order: 27,
    category: 'cost'
  },
  {
    id: 'landing_page_view',
    label: 'Page View',
    description: 'Pessoas que clicaram no anúncio e esperaram a página carregar por completo. Conta visitas reais, não só cliques.',
    type: 'number',
    visible: false,
    order: 28,
    category: 'cost'
  },
  {
    id: 'cost_per_landing_page_view',
    label: 'Custo/Page View',
    description: 'Quanto custa cada visita em que a página carregou.',
    type: 'currency',
    visible: false,
    order: 29,
    category: 'cost'
  },

  // === MÉTRICAS DE ALCANCE E FREQUÊNCIA ===
  {
    id: 'reach',
    label: 'Alcance',
    description: 'Quantas pessoas diferentes viram o anúncio.',
    type: 'number',
    visible: false,
    order: 12,
    category: 'reach'
  },
  {
    id: 'frequency',
    label: 'Frequência',
    description: 'Quantas vezes, em média, cada pessoa viu o anúncio. Valores altos indicam público saturado.',
    type: 'number',
    visible: true,
    order: 12,
    category: 'frequency'
  },
  {
    id: 'unique_clicks',
    label: 'Cliques únicos (todos)',
    description: 'Quantas pessoas diferentes clicaram no anúncio, de qualquer forma. Cada pessoa conta uma vez.',
    type: 'number',
    visible: false,
    order: 14,
    category: 'reach'
  },
  {
    id: 'inline_link_clicks',
    label: 'Cliques no Link',
    description: 'Cliques no link do anúncio, normalmente o que leva à página de vendas.',
    type: 'number',
    visible: true,
    order: 8,
    category: 'engagement'
  },
  {
    id: 'unique_ctr',
    label: 'CTR único (todos)',
    description: 'Percentual das pessoas alcançadas que clicaram no anúncio, de qualquer forma.',
    type: 'percentage',
    visible: false,
    order: 16,
    category: 'reach'
  },
  {
    id: 'inline_link_click_ctr',
    label: 'CTR (taxa de cliques no link)',
    description: 'De cada 100 impressões, quantas viraram clique no link. Mede a força do anúncio para levar gente à página.',
    type: 'percentage',
    visible: true,
    order: 11,
    category: 'engagement'
  },
  {
    id: 'inline_post_engagement',
    label: 'Engajamentos com o post',
    description: 'Interações com a publicação do anúncio: curtidas, comentários, compartilhamentos e cliques.',
    type: 'number',
    visible: false,
    order: 18,
    category: 'engagement'
  },
  {
    id: 'unique_inline_link_clicks',
    label: 'Cliques no link únicos',
    description: 'Quantas pessoas diferentes clicaram no link do anúncio. Cada pessoa conta uma vez.',
    type: 'number',
    visible: false,
    order: 19,
    category: 'engagement'
  },
  {
    id: 'unique_inline_link_click_ctr',
    label: 'CTR único (taxa de cliques no link)',
    description: 'Percentual das pessoas alcançadas que clicaram no link do anúncio.',
    type: 'percentage',
    visible: false,
    order: 20,
    category: 'engagement'
  },

  // === MÉTRICAS DE VÍDEO ===
  {
    id: 'video_play_actions',
    label: 'Reproduções de Vídeo',
    description: 'Vezes que o vídeo começou a ser reproduzido.',
    type: 'number',
    visible: false,
    order: 21,
    category: 'video'
  },
  {
    id: 'video_p25_watched_actions',
    label: 'Visualizações 25%',
    description: 'Vezes que o vídeo foi assistido até 25% da duração.',
    type: 'number',
    visible: false,
    order: 22,
    category: 'video'
  },
  {
    id: 'video_p50_watched_actions',
    label: 'Visualizações 50%',
    description: 'Vezes que o vídeo foi assistido até 50% da duração.',
    type: 'number',
    visible: false,
    order: 23,
    category: 'video'
  },
  {
    id: 'video_p75_watched_actions',
    label: 'Visualizações 75%',
    description: 'Vezes que o vídeo foi assistido até 75% da duração.',
    type: 'number',
    visible: false,
    order: 24,
    category: 'video'
  },
  {
    id: 'video_p95_watched_actions',
    label: 'Visualizações 95%',
    description: 'Vezes que o vídeo foi assistido até 95% da duração.',
    type: 'number',
    visible: false,
    order: 25,
    category: 'video'
  },
  {
    id: 'video_p100_watched_actions',
    label: 'Visualizações 100%',
    description: 'Vezes que o vídeo foi assistido até o fim.',
    type: 'number',
    visible: false,
    order: 26,
    category: 'video'
  },

  // === MÉTRICAS DE FUNIL DE VÍDEO (Hook / Body / CTA) ===
  // Calculadas pelo vmetrics a partir de campos nativos da Meta (video_play_actions,
  // video_p75_watched_actions, impressions, inline_link_clicks, conversions e a contagem de
  // visualizações de vídeo de 3+ segundos) — não existem prontas na API de Insights.
  {
    id: 'video_hook_rate',
    label: 'Hook Rate',
    description: 'De cada 100 vezes que o anúncio apareceu, quantas o vídeo passou de 3 segundos. Mede o gancho; também chamado de thumbstop ratio.',
    type: 'percentage',
    visible: false,
    order: 27,
    category: 'video'
  },
  {
    id: 'video_hook_retention',
    label: 'Retenção do Hook',
    description: 'Dos que deram play, quantos ficaram pelo menos 3 segundos. Mede a copy do gancho.',
    type: 'percentage',
    visible: false,
    order: 28,
    category: 'video'
  },
  {
    id: 'video_hook_play_rate',
    label: 'Play Rate do Hook',
    description: 'Dos que viram o anúncio, quantos deram play no vídeo. Mede o visual dos primeiros segundos.',
    type: 'percentage',
    visible: false,
    order: 29,
    category: 'video'
  },
  {
    id: 'video_body_retention',
    label: 'Retenção do Body',
    description: 'Dos que deram play, quantos chegaram a 75% do vídeo. Mede formato, edição e condução.',
    type: 'percentage',
    visible: false,
    order: 30,
    category: 'video'
  },
  {
    id: 'video_body_conversion',
    label: 'Conversão do Body',
    description: 'Dos que chegaram a 75% do vídeo, quantos compraram. Mede a copy do corpo do vídeo.',
    type: 'percentage',
    visible: false,
    order: 31,
    category: 'video'
  },
  {
    id: 'video_cta_rate',
    label: 'CTA',
    description: 'Dos que chegaram a 75% do vídeo, quantos clicaram no link. Mede a chamada para ação; pode passar de 100%, pois há cliques antes dos 75%.',
    type: 'percentage',
    visible: false,
    order: 32,
    category: 'video'
  },

  // === MÉTRICAS DERIVADAS (jan/2027) ===
  // Calculadas em lib/extra-metrics.ts a partir dos dados nativos da Meta. Todas opt-in (fora de
  // DEFAULT_METRIC_IDS). Compras/Conversões vêm do pixel/CAPI lido pela Meta; plataformas de venda
  // (ex.: Deu ROI) atribuem por outra via e podem divergir — não é erro de coluna.
  {
    id: 'average_ticket',
    label: 'Ticket Médio',
    description: 'Valor médio de cada compra atribuída pela Meta.',
    type: 'currency',
    visible: false,
    order: 41,
    category: 'funnel'
  },
  {
    id: 'connect_rate',
    label: 'Connect Rate',
    description: 'Dos que clicaram no link, quantos carregaram a página. Taxa baixa indica página lenta ou pixel falhando.',
    type: 'percentage',
    visible: false,
    order: 42,
    category: 'funnel'
  },
  {
    id: 'page_conversion_rate',
    label: 'Conversão da Página',
    description: 'Dos que carregaram a página, quantos iniciaram o checkout. Mede a página de vendas e a oferta.',
    type: 'percentage',
    visible: false,
    order: 42.5,
    category: 'funnel'
  },
  {
    id: 'overall_conversion_rate',
    label: 'Conversão Geral',
    description: 'Dos que carregaram a página, quantos compraram. Visão do funil inteiro, página e checkout juntos.',
    type: 'percentage',
    visible: false,
    order: 42.7,
    category: 'funnel'
  },
  {
    id: 'checkout_to_purchase_rate',
    label: 'Checkout → Compra',
    description: 'Dos que iniciaram o checkout, quantos compraram. Mede a etapa de pagamento.',
    type: 'percentage',
    visible: false,
    order: 43,
    category: 'funnel'
  },
  {
    id: 'add_to_cart',
    label: 'Adições ao Carrinho',
    description: 'Vezes que alguém adicionou um produto ao carrinho. Só aparece se o seu site envia esse evento (AddToCart).',
    type: 'number',
    visible: false,
    order: 44,
    category: 'funnel'
  },
  {
    id: 'cost_per_add_to_cart',
    label: 'Custo por Adição ao Carrinho',
    description: 'Quanto custa cada adição ao carrinho.',
    type: 'currency',
    visible: false,
    order: 45,
    category: 'funnel'
  },
  {
    id: 'view_content',
    label: 'Visualizações de Conteúdo',
    description: 'Vezes que alguém viu a página de um produto ou conteúdo. Só aparece se o seu site envia esse evento (ViewContent).',
    type: 'number',
    visible: false,
    order: 46,
    category: 'funnel'
  },
  {
    id: 'cost_per_view_content',
    label: 'Custo por Visualização de Conteúdo',
    description: 'Quanto custa cada visualização de conteúdo.',
    type: 'currency',
    visible: false,
    order: 47,
    category: 'funnel'
  },
  {
    id: 'outbound_clicks',
    label: 'Cliques de Saída',
    description: 'Cliques em links que levam para fora da Meta, como a sua página de vendas.',
    type: 'number',
    visible: false,
    order: 48,
    category: 'funnel'
  },
  {
    id: 'cost_per_outbound_click',
    label: 'Custo por Clique de Saída',
    description: 'Quanto custa cada clique de saída.',
    type: 'currency',
    visible: false,
    order: 49,
    category: 'funnel'
  },
  {
    id: 'video_thruplay',
    label: 'ThruPlays',
    description: 'Vezes que o vídeo foi assistido por pelo menos 15 segundos ou até o fim, quando tem menos de 15 segundos.',
    type: 'number',
    visible: false,
    order: 50,
    category: 'video'
  },
  {
    id: 'cost_per_thruplay',
    label: 'Custo por ThruPlay',
    description: 'Quanto custa cada ThruPlay.',
    type: 'currency',
    visible: false,
    order: 51,
    category: 'video'
  },
  {
    id: 'video_hold_rate',
    label: 'Hold Rate',
    description: 'De quem passou dos 3 segundos, quantos assistiram 15 segundos ou até o fim. Mede se o vídeo segura.',
    type: 'percentage',
    visible: false,
    order: 52,
    category: 'video'
  },
  {
    id: 'video_retention_25',
    label: 'Retenção 25% (pós-hook)',
    description: 'De quem passou dos 3 segundos, quantos chegaram a 25% do vídeo.',
    type: 'percentage',
    visible: false,
    order: 53,
    category: 'video'
  },
  {
    id: 'video_retention_50',
    label: 'Retenção 50% (pós-hook)',
    description: 'De quem passou dos 3 segundos, quantos chegaram a 50% do vídeo.',
    type: 'percentage',
    visible: false,
    order: 54,
    category: 'video'
  },
  {
    id: 'video_retention_75',
    label: 'Retenção 75% (pós-hook)',
    description: 'De quem passou dos 3 segundos, quantos chegaram a 75% do vídeo. Difere da Retenção do Body, que conta a partir de quem deu play.',
    type: 'percentage',
    visible: false,
    order: 55,
    category: 'video'
  },
  {
    id: 'video_retention_100',
    label: 'Retenção 100% (pós-hook)',
    description: 'De quem passou dos 3 segundos, quantos assistiram o vídeo até o fim.',
    type: 'percentage',
    visible: false,
    order: 56,
    category: 'video'
  },
  {
    id: 'messaging_conversations',
    label: 'Conversas Iniciadas',
    description: 'Conversas por mensagem iniciadas a partir do anúncio (janela de 7 dias). Não entra em Conversões, Lucro nem ROAS.',
    type: 'number',
    visible: false,
    order: 57,
    category: 'messaging'
  },
  {
    id: 'cost_per_messaging_conversation',
    label: 'Custo por Conversa Iniciada',
    description: 'Quanto custa cada conversa iniciada.',
    type: 'currency',
    visible: false,
    order: 58,
    category: 'messaging'
  },
  {
    id: 'messaging_new_contacts',
    label: 'Novos Contatos (Mensagens)',
    description: 'Pessoas que mandaram a primeira mensagem, ou seja, contatos novos. Não entra em Conversões.',
    type: 'number',
    visible: false,
    order: 59,
    category: 'messaging'
  },
  {
    id: 'cost_per_messaging_new_contact',
    label: 'Custo por Novo Contato',
    description: 'Quanto custa cada novo contato por mensagem.',
    type: 'currency',
    visible: false,
    order: 60,
    category: 'messaging'
  },
  {
    id: 'quality_ranking',
    label: 'Ranking de Qualidade',
    description: 'Como a Meta avalia a qualidade do anúncio frente a outros que disputam o mesmo público. Só em Conjuntos e Anúncios.',
    type: 'text',
    visible: false,
    order: 61,
    category: 'basic'
  },
  {
    id: 'engagement_rate_ranking',
    label: 'Ranking de Engajamento',
    description: 'Como a Meta avalia o engajamento esperado do anúncio frente a outros que disputam o mesmo público. Só em Conjuntos e Anúncios.',
    type: 'text',
    visible: false,
    order: 62,
    category: 'basic'
  },
  {
    id: 'conversion_rate_ranking',
    label: 'Ranking de Conversão',
    description: 'Como a Meta avalia a taxa de conversão esperada do anúncio frente a outros com o mesmo objetivo e público. Só em Conjuntos e Anúncios.',
    type: 'text',
    visible: false,
    order: 63,
    category: 'basic'
  },

  // === LANCE ===
  // Não é uma métrica da Insights API — vem do próprio objeto do conjunto de anúncios
  // (bid_amount, já buscado em app/api/meta-business/adsets/route.ts) e é editável (célula com
  // BidEditor em vez de texto formatado — ver o caso especial pra 'bid_amount' em
  // components/meta-business/AdSetsTable.tsx). Fica de fora, opt-in (visible: false, fora de
  // DEFAULT_METRIC_IDS): antes era coluna fixa sempre visível, virou selecionável como qualquer
  // outra métrica a pedido do usuário.
  {
    id: 'bid_amount',
    label: 'Limite de Lance',
    description: 'Limite de lance do conjunto, editável quando o lance é manual (Cost Cap ou Bid Cap). Lance automático não é editável.',
    type: 'currency',
    visible: false,
    order: 33,
    category: 'cost'
  },

  // === ÚLT. ATUALIZAÇÃO ===
  // Não é métrica da Meta: são os números do dia (gasto, lucro, vendas, ROI) no instante de cada
  // alteração feita pelo vmetrics (orçamento, ligar/pausar, lance), guardados em
  // change_snapshots (ver lib/change-snapshots.ts) — mesma ideia da coluna da Utmify. Só existe
  // em Campanhas e Conjuntos (célula especial 'last_updates' nessas duas tabelas); opt-in como
  // 'bid_amount' (fora de DEFAULT_METRIC_IDS).
  {
    id: 'last_updates',
    label: 'Última Atualização',
    description: 'Última mudança de orçamento ou lance feita pelo vmetrics, com gasto, lucro, vendas e ROAS do dia naquele momento. Só em Campanhas e Conjuntos.',
    type: 'text',
    visible: false,
    order: 34,
    category: 'basic'
  },

  // === IDENTIFICADOR ===
  // Já vem de graça em toda busca (campaign_id está em CAMPAIGN_ALWAYS_FIELDS/
  // ADSET_OR_AD_ALWAYS_FIELDS — ver lib/insights-fields.ts), só não era exposto como coluna. Tipo
  // 'text': é um ID numérico grande (frequentemente 15+ dígitos), não uma métrica pra formatar/
  // somar — ver tratamento especial desse tipo em formatMetricValue/metricTotals nas 4 tabelas.
  // Na aba Campanhas o campo equivalente é o próprio `id` da campanha (não existe `campaign_id`
  // separado no objeto) — ver caso especial em CampaignsTable.tsx.
  {
    id: 'campaign_id',
    label: 'ID da Campanha',
    description: 'Identificador da campanha na Meta. Útil para cruzar com outras ferramentas.',
    type: 'text',
    visible: false,
    order: 34,
    category: 'basic'
  },
  // Só faz sentido na aba Anúncios (é o `id` do próprio anúncio, devolvido pela rota de anúncios
  // como `ad_id`) — a página esconde essa coluna nas abas Contas/Campanhas/Conjuntos.
  {
    id: 'ad_id',
    label: 'ID do Anúncio',
    description: 'Identificador do anúncio na Meta. Útil para cruzar com outras ferramentas.',
    type: 'text',
    visible: false,
    order: 35,
    category: 'basic'
  },
  // Na aba Conjuntos é o `id` do próprio conjunto (devolvido pela rota como `adset_id`); na aba
  // Anúncios é a referência real ao conjunto pai de cada anúncio. Escondida em Contas/Campanhas.
  {
    id: 'adset_id',
    label: 'ID do Conjunto',
    description: 'Identificador do conjunto de anúncios na Meta. Útil para cruzar com outras ferramentas.',
    type: 'text',
    visible: false,
    order: 36,
    category: 'basic'
  }
]

// Métricas principais para o dashboard (as mais importantes)
export const MAIN_METRICS: MetricConfig[] = ALL_METRICS.filter(metric => metric.visible)

// Ordem/seleção padrão de colunas (base "estilo Meta Ads Manager" definida pelo usuário) usada
// quando ainda não existe nenhuma preferência salva (ver lib/column-preferences.ts). É uma lista
// explícita de ids, na ordem exata desejada — não depende da ordem física de ALL_METRICS nem do
// campo `order` de cada métrica (que hoje não é usado para renderização, só como metadado).
export const DEFAULT_METRIC_IDS: string[] = [
  'impressions',
  'spend',
  'conversions',
  'cost_per_conversion',
  'conversion_values',
  'initiate_checkout',
  'cost_per_initiate_checkout',
  'inline_link_clicks',
  'cost_per_inline_link_click',
  'cpm',
  'inline_link_click_ctr',
  'frequency',
]

/**
 * Monta o array de MetricConfig (na ordem de `metricIds`, com o restante das métricas
 * disponíveis marcadas como não visíveis) a partir de uma lista ordenada de ids — a mesma
 * transformação usada tanto para o estado inicial quanto para quando o usuário salva uma nova
 * seleção no modal de personalização de colunas.
 */
export function buildMetricsFromIds(metricIds: string[]): MetricConfig[] {
  const visibleMetrics = metricIds
    .map(id => ALL_METRICS.find(metric => metric.id === id))
    .filter(Boolean)
    .map(metric => ({ ...(metric as MetricConfig), visible: true }))

  const hiddenMetrics = ALL_METRICS
    .filter(metric => !metricIds.includes(metric.id))
    .map(metric => ({ ...metric, visible: false }))

  return [...visibleMetrics, ...hiddenMetrics]
}

// Categorização das métricas para filtros
export const METRICS_BY_CATEGORY = {
  basic: ALL_METRICS.filter(m => m.category === 'basic'),
  cost: ALL_METRICS.filter(m => m.category === 'cost'),
  engagement: ALL_METRICS.filter(m => m.category === 'engagement'),
  video: ALL_METRICS.filter(m => m.category === 'video'),
  reach: ALL_METRICS.filter(m => m.category === 'reach'),
  frequency: ALL_METRICS.filter(m => m.category === 'frequency')
}

// Categorias organizadas por ordem de importância
export const CATEGORY_ORDER = [
  'basic',
  'cost',
  'reach',
  'frequency',
  'engagement',
  'video'
]

// Labels das categorias para exibição
export const CATEGORY_LABELS = {
  basic: 'Métricas Básicas',
  cost: 'Custo',
  reach: 'Alcance',
  frequency: 'Frequência',
  engagement: 'Engajamento',
  video: 'Vídeo'
}