// Métricas derivadas/adicionais do painel "Meta Business" (ticket médio, cliques de saída, connect
// rate, funil de vídeo por etapas, carrinho, visualização de conteúdo, mensagens, rankings).
//
// Tudo é calculado a partir de UMA linha de /insights (`insight`), do mesmo jeito nas 4 rotas
// (contas, campanhas, conjuntos, anúncios), pra não duplicar fórmula em 4 lugares.
//
// REGRA DE OURO (auditoria jan/2027): eventos de funil/contato são lidos de `actions` por
// action_type específico e NUNCA entram em "Conversões" (= só compras). Mensagens iniciadas são
// `onsite_conversion.messaging_*` — um action_type próprio, que não é compra e não se mistura com
// `omni_purchase`. O campo `conversions` da API (eventos de contato) continua sem uso.

export interface ExtraMetrics {
  // Compras e funil
  average_ticket: number
  connect_rate: number
  page_conversion_rate: number
  overall_conversion_rate: number
  arpu: number
  revenue_per_click: number
  checkout_to_purchase_rate: number
  add_to_cart: number
  cost_per_add_to_cart: number
  view_content: number
  cost_per_view_content: number
  outbound_clicks: number
  cost_per_outbound_click: number

  // Vídeo por etapas: cada retenção é medida sobre quem passou dos 3 s (o hook). As colunas
  // existentes Hook / Retenção do Hook / Retenção do Body / CTA NÃO foram alteradas.
  video_thruplay: number
  cost_per_thruplay: number
  video_hold_rate: number
  video_retention_25: number
  video_retention_50: number
  video_retention_75: number
  video_retention_100: number

  // Mensagens (campanhas de conversa)
  messaging_conversations: number
  cost_per_messaging_conversation: number
  messaging_new_contacts: number
  cost_per_messaging_new_contact: number

  // Rankings (só existem em conjunto/anúncio; texto já traduzido)
  quality_ranking: string | null
  engagement_rate_ranking: string | null
  conversion_rate_ranking: string | null
}

export const EMPTY_EXTRA_METRICS: ExtraMetrics = {
  average_ticket: 0,
  connect_rate: 0,
  page_conversion_rate: 0,
  overall_conversion_rate: 0,
  arpu: 0,
  revenue_per_click: 0,
  checkout_to_purchase_rate: 0,
  add_to_cart: 0,
  cost_per_add_to_cart: 0,
  view_content: 0,
  cost_per_view_content: 0,
  outbound_clicks: 0,
  cost_per_outbound_click: 0,
  video_thruplay: 0,
  cost_per_thruplay: 0,
  video_hold_rate: 0,
  video_retention_25: 0,
  video_retention_50: 0,
  video_retention_75: 0,
  video_retention_100: 0,
  messaging_conversations: 0,
  cost_per_messaging_conversation: 0,
  messaging_new_contacts: 0,
  cost_per_messaging_new_contact: 0,
  quality_ranking: null,
  engagement_rate_ranking: null,
  conversion_rate_ranking: null
}

// Variantes de action_type por evento (o mesmo evento aparece com nomes diferentes conforme a
// origem do sinal — ver seção 6 do doc meta-api-reference). Ordem = prioridade.
const ACTION_TYPES: Record<string, string[]> = {
  purchase: [
    'omni_purchase',
    'onsite_web_purchase',
    'onsite_web_app_purchase',
    'offsite_conversion.fb_pixel_purchase',
    'web_in_store_purchase',
    'web_app_in_store_purchase',
    'purchase'
  ],
  initiate_checkout: [
    'omni_initiated_checkout',
    'onsite_web_initiate_checkout',
    'offsite_conversion.fb_pixel_initiate_checkout',
    'initiate_checkout'
  ],
  landing_page_view: [
    'omni_landing_page_view',
    'onsite_web_landing_page_view',
    'offsite_conversion.fb_pixel_landing_page_view',
    'landing_page_view'
  ],
  add_to_cart: [
    'omni_add_to_cart',
    'onsite_web_add_to_cart',
    'offsite_conversion.fb_pixel_add_to_cart',
    'add_to_cart'
  ],
  view_content: [
    'omni_view_content',
    'onsite_web_view_content',
    'offsite_conversion.fb_pixel_view_content',
    'view_content'
  ],
  // 3 s de vídeo (o mesmo valor que o Gerenciador chama de "reproduções de 3 segundos")
  video_view: ['video_view'],
  // Mensagens: conversas iniciadas (janela de 7 dias) e novos contatos (primeira resposta).
  messaging_conversation: ['onsite_conversion.messaging_conversation_started_7d'],
  messaging_new_contact: ['onsite_conversion.messaging_first_reply']
}

function pickAction(list: any, key: string): number {
  if (!Array.isArray(list)) return 0
  for (const type of ACTION_TYPES[key] || [key]) {
    const found = list.find((item: any) => item.action_type === type)
    if (found) return parseFloat(found.value || '0') || 0
  }
  return 0
}

// Campos de vídeo/cliques de saída chegam como lista AdsActionStats ([{action_type, value}]).
function sumList(list: any): number {
  if (!list) return 0
  if (Array.isArray(list)) return list.reduce((t: number, a: any) => t + (parseFloat(a?.value || '0') || 0), 0)
  return parseFloat(String(list)) || 0
}

const ratio = (num: number, den: number, mult = 1) => (den > 0 ? (num / den) * mult : 0)

// Rankings da Meta são enums de texto (ABOVE_AVERAGE, AVERAGE, BELOW_AVERAGE_35/20/10, UNKNOWN).
const RANKING_LABELS: Record<string, string> = {
  ABOVE_AVERAGE: 'Acima da média',
  AVERAGE: 'Média',
  BELOW_AVERAGE_35: 'Abaixo (35% piores)',
  BELOW_AVERAGE_20: 'Abaixo (20% piores)',
  BELOW_AVERAGE_10: 'Abaixo (10% piores)'
}
export function rankingLabel(value: any): string | null {
  if (!value || typeof value !== 'string') return null
  return RANKING_LABELS[value] ?? null // UNKNOWN / valor novo => "-"
}

export function computeExtraMetrics(insight: any): ExtraMetrics {
  if (!insight) return { ...EMPTY_EXTRA_METRICS }

  const spend = parseFloat(insight.spend || '0') || 0
  const linkClicks = parseFloat(insight.inline_link_clicks || '0') || 0

  const purchases = pickAction(insight.actions, 'purchase')
  const purchaseValue = pickAction(insight.action_values, 'purchase')
  const checkouts = pickAction(insight.actions, 'initiate_checkout')
  const lpv = pickAction(insight.actions, 'landing_page_view')
  const addToCart = pickAction(insight.actions, 'add_to_cart')
  const viewContent = pickAction(insight.actions, 'view_content')
  const outbound = sumList(insight.outbound_clicks)

  const views3s = pickAction(insight.actions, 'video_view')
  const p25 = sumList(insight.video_p25_watched_actions)
  const p50 = sumList(insight.video_p50_watched_actions)
  const p75 = sumList(insight.video_p75_watched_actions)
  const p100 = sumList(insight.video_p100_watched_actions)
  const thruplay = sumList(insight.video_thruplay_watched_actions)

  const conversations = pickAction(insight.actions, 'messaging_conversation')
  const newContacts = pickAction(insight.actions, 'messaging_new_contact')

  return {
    average_ticket: ratio(purchaseValue, purchases),
    connect_rate: ratio(lpv, linkClicks, 100),
    page_conversion_rate: ratio(checkouts, lpv, 100),
    overall_conversion_rate: ratio(purchases, lpv, 100),
    arpu: ratio(purchaseValue, lpv),
    revenue_per_click: ratio(purchaseValue, linkClicks),
    checkout_to_purchase_rate: ratio(purchases, checkouts, 100),
    add_to_cart: addToCart,
    cost_per_add_to_cart: ratio(spend, addToCart),
    view_content: viewContent,
    cost_per_view_content: ratio(spend, viewContent),
    outbound_clicks: outbound,
    cost_per_outbound_click: ratio(spend, outbound),

    video_thruplay: thruplay,
    cost_per_thruplay: ratio(spend, thruplay),
    video_hold_rate: ratio(thruplay, views3s, 100),
    video_retention_25: ratio(p25, views3s, 100),
    video_retention_50: ratio(p50, views3s, 100),
    video_retention_75: ratio(p75, views3s, 100),
    video_retention_100: ratio(p100, views3s, 100),

    messaging_conversations: conversations,
    cost_per_messaging_conversation: ratio(spend, conversations),
    messaging_new_contacts: newContacts,
    cost_per_messaging_new_contact: ratio(spend, newContacts),

    quality_ranking: rankingLabel(insight.quality_ranking),
    engagement_rate_ranking: rankingLabel(insight.engagement_rate_ranking),
    conversion_rate_ranking: rankingLabel(insight.conversion_rate_ranking)
  }
}
