// Anúncios de IMAGEM não têm dados de vídeo (hook, retenção, ThruPlay...). Em vez de mostrar 0,00%
// (parece desempenho péssimo), as colunas de vídeo mostram "-" só nessas linhas.
// Anúncio de VÍDEO com métricas zeradas continua exibindo 0. A marcação `is_image_ad` vem da rota
// de anúncios (criativo conhecido, object_type diferente de VIDEO e nenhuma reprodução de vídeo).
// Nos níveis conta/campanha/conjunto a linha não tem `is_image_ad`, então nada muda ali.
export const VIDEO_METRIC_IDS = new Set([
  'video_hook_rate',
  'video_hook_retention',
  'video_hook_play_rate',
  'video_body_retention',
  'video_body_conversion',
  'video_cta_rate',
  'video_hold_rate',
  'video_retention_25',
  'video_retention_50',
  'video_retention_75',
  'video_retention_100',
  'video_thruplay',
  'cost_per_thruplay'
])

/** Valor da métrica na linha; `null` (=> "-") quando é coluna de vídeo e o anúncio é de imagem. */
export function metricValueOf(row: any, metricId: string): any {
  if (row?.is_image_ad && VIDEO_METRIC_IDS.has(metricId)) return null
  return row?.[metricId]
}

/** Rodapé: "-" quando todas as linhas são anúncios de imagem (não há vídeo para agregar). */
export function totalHasNoBase(rows: any[], metricId: string): boolean {
  if (!VIDEO_METRIC_IDS.has(metricId)) return false
  return rows.length > 0 && rows.every((r) => r?.is_image_ad)
}
