/**
 * Camada de dados para a persistência de "colunas selecionadas" (Meta Business).
 *
 * Antes disso, a seleção de colunas do usuário só vivia no localStorage do navegador via
 * hooks/useSelectedMetrics.ts — além de um bug de ordem de useEffect que fazia a seleção salva
 * ser sobrescrita pelo padrão a cada carregamento da página (ver hooks/useSelectedMetrics.ts),
 * isso também significava que a seleção não acompanhava o usuário entre navegadores/dispositivos.
 *
 * Este módulo persiste a seleção (lista ordenada de ids de métrica) no Supabase, por usuário
 * vmetrics autenticado (user_id = auth.users.id, igual meta_connections e as rotas de
 * meta-business/* — ver lib/supabase/server.ts -> getAuthenticatedUserId) e por "view"
 * (view_key), para permitir reaproveitar a mesma tabela caso outras telas ganhem seletores de
 * coluna no futuro.
 *
 * Antes usava fb_user_id (cookie do perfil do Facebook), que nunca era setado em nenhum fluxo
 * real do app — toda gravação falhava com 401 silenciosamente (ver hooks/useColumnPreferences.ts)
 * e a tabela ficava sempre vazia, mesmo com a seleção "funcionando" via cache em localStorage.
 */

import { getSupabaseAdmin } from './supabase-admin'

export async function getColumnPreferences(userId: string, viewKey: string): Promise<string[] | null> {
  const supabase = getSupabaseAdmin()

  const { data, error } = await supabase
    .from('column_preferences')
    .select('metric_ids')
    .eq('user_id', userId)
    .eq('view_key', viewKey)
    .maybeSingle()

  if (error) throw new Error(`Falha ao buscar preferências de colunas: ${error.message}`)
  if (!data) return null

  const metricIds = data.metric_ids
  return Array.isArray(metricIds) ? (metricIds as string[]) : null
}

export async function saveColumnPreferences(
  userId: string,
  viewKey: string,
  metricIds: string[]
): Promise<void> {
  const supabase = getSupabaseAdmin()

  const { error } = await supabase
    .from('column_preferences')
    .upsert(
      {
        user_id: userId,
        view_key: viewKey,
        metric_ids: metricIds,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,view_key' }
    )

  if (error) throw new Error(`Falha ao salvar preferências de colunas: ${error.message}`)
}

/**
 * Configurações simples do usuário (objeto JSON) — ex.: moeda de exibição.
 *
 * Reaproveita a tabela `column_preferences` (coluna jsonb `metric_ids` aceita qualquer JSON) com um
 * `view_key` prefixado por "setting:", para não exigir uma tabela nova. As leituras de colunas
 * (getColumnPreferences) só aceitam listas, então nunca confundem uma configuração com colunas.
 */
const SETTING_PREFIX = 'setting:'

export async function getUserSetting(userId: string, key: string): Promise<Record<string, unknown> | null> {
  const supabase = getSupabaseAdmin()

  const { data, error } = await supabase
    .from('column_preferences')
    .select('metric_ids')
    .eq('user_id', userId)
    .eq('view_key', SETTING_PREFIX + key)
    .maybeSingle()

  if (error) throw new Error(`Falha ao buscar configuração: ${error.message}`)
  const value = data?.metric_ids
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

export async function saveUserSetting(userId: string, key: string, value: Record<string, unknown>): Promise<void> {
  const supabase = getSupabaseAdmin()

  const { error } = await supabase
    .from('column_preferences')
    .upsert(
      {
        user_id: userId,
        view_key: SETTING_PREFIX + key,
        metric_ids: value,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,view_key' }
    )

  if (error) throw new Error(`Falha ao salvar configuração: ${error.message}`)
}
