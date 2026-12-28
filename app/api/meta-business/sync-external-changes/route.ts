import { NextRequest, NextResponse } from 'next/server'
import { resolveMetaAccessToken } from '@/lib/meta-connections'
import { getAuthenticatedUserId } from '@/lib/supabase/server'
import { syncExternalBudgetChanges, SyncResult } from '@/lib/external-budget-sync'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// POST { accountIds: string[], dryRun?: boolean } -> { recorded, results }
// Confere o histórico de alterações da Meta e registra, na coluna "Última atualização", mudanças de
// orçamento feitas FORA do vmetrics (ver lib/external-budget-sync.ts). O cliente chama quando o
// usuário abre/atualiza Campanhas/Conjuntos (no máx. 1x a cada poucos minutos por conta).
// dryRun = só lê e devolve o que seria registrado (não grava nada).
export async function POST(request: NextRequest) {
  try {
    const userId = await getAuthenticatedUserId()
    if (!userId) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })
    const body = await request.json().catch(() => null)
    const accountIds: string[] = Array.isArray(body?.accountIds)
      ? Array.from(new Set<string>(body.accountIds.filter((x: unknown) => typeof x === 'string' && /^(act_)?\d{5,20}$/.test(x)))).slice(0, 10)
      : []
    const dryRun = body?.dryRun === true
    const results: SyncResult[] = []
    for (const accountId of accountIds) {
      try {
        const token = await resolveMetaAccessToken(request.cookies.get('fb_access_token')?.value, accountId, userId)
        if (!token) {
          results.push({ accountId, recorded: 0, skipped: 'sem_token' })
          continue
        }
        results.push(await syncExternalBudgetChanges({ userId, accountId, accessToken: token, dryRun }))
      } catch (error: any) {
        console.error('[sync-external-changes] erro na conta', accountId, error?.message)
        results.push({ accountId, recorded: 0, skipped: 'erro' })
      }
    }
    return NextResponse.json({ success: true, recorded: results.reduce((t, r) => t + r.recorded, 0), results })
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error?.message || 'Erro' }, { status: 500 })
  }
}
