// Métricas que não se aplicam quando não há "base" (ex.: métricas de vídeo num anúncio de imagem,
// custo por conversa numa campanha que não é de mensagens). Em vez de mostrar 0,00% / R$ 0,00
// (que parece desempenho péssimo), a tabela mostra "-" e a ordenação manda a linha para o fim.
// Vale só para as colunas de funil/vídeo/mensagens criadas em jan/2027 e para as 5 do 5D; as
// demais colunas continuam como sempre.
const VIDEO_BASE = 'video_play_actions'

export const DASH_WHEN_NO_BASE: Record<string, string> = {
  // Vídeo (5D + extras): sem nenhuma reprodução de vídeo não existe hook/retenção
  video_hook_rate: VIDEO_BASE,
  video_hook_retention: VIDEO_BASE,
  video_hook_play_rate: VIDEO_BASE,
  video_body_retention: VIDEO_BASE,
  video_body_conversion: VIDEO_BASE,
  video_cta_rate: VIDEO_BASE,
  video_hold_rate: VIDEO_BASE,
  video_retention_25: VIDEO_BASE,
  video_retention_50: VIDEO_BASE,
  video_retention_75: VIDEO_BASE,
  video_retention_100: VIDEO_BASE,
  video_thruplay: VIDEO_BASE,
  cost_per_thruplay: 'video_thruplay',
  // Funil e mensagens: custo/taxa só existem quando há o evento na base
  average_ticket: 'conversions',
  connect_rate: 'inline_link_clicks',
  page_conversion_rate: 'landing_page_view',
  checkout_to_purchase_rate: 'initiate_checkout',
  cost_per_add_to_cart: 'add_to_cart',
  cost_per_view_content: 'view_content',
  cost_per_outbound_click: 'outbound_clicks',
  cost_per_messaging_conversation: 'messaging_conversations',
  cost_per_messaging_new_contact: 'messaging_new_contacts'
}

const num = (v: unknown) => {
  const n = typeof v === 'number' ? v : parseFloat(String(v))
  return isNaN(n) ? 0 : n
}

/** Valor da métrica na linha; `null` quando ela não se aplica (sem base) → a tabela mostra "-". */
export function metricValueOf(row: any, metricId: string): any {
  const base = DASH_WHEN_NO_BASE[metricId]
  if (base && !(num(row?.[base]) > 0)) return null
  return row?.[metricId]
}

/** Rodapé: "-" quando nenhuma linha selecionada tem a base da métrica. */
export function totalHasNoBase(rows: any[], metricId: string): boolean {
  const base = DASH_WHEN_NO_BASE[metricId]
  if (!base) return false
  return rows.reduce((s, r) => s + num(r?.[base]), 0) === 0
}
