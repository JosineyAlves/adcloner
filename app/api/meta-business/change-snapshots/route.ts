import { NextRequest, NextResponse } from 'next/server'
import { getAuthenticatedUserId } from '@/lib/supabase/server'
import { listSnapshots } from '@/lib/change-snapshots'

export const dynamic = 'force-dynamic'

// POST { entityType: 'campaign' | 'adset', ids: string[] } -> { snapshots: { [id]: SnapshotRow[] } }
// (POST e não GET porque a lista de IDs pode ser grande demais para a URL.)
export async function POST(request: NextRequest) {
  try {
    const userId = await getAuthenticatedUserId()
    if (!userId) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })
    const body = await request.json()
    const entityType = body?.entityType === 'adset' ? 'adset' : body?.entityType === 'campaign' ? 'campaign' : null
    const ids: string[] = Array.isArray(body?.ids)
      ? body.ids.filter((x: unknown) => typeof x === 'string' && /^\d{1,32}$/.test(x)).slice(0, 500)
      : []
    if (!entityType) return NextResponse.json({ error: 'entityType inválido' }, { status: 400 })
    const snapshots = await listSnapshots(userId, entityType, ids)
    return NextResponse.json({ success: true, snapshots })
  } catch (error: any) {
    console.error('[api/change-snapshots] erro:', error)
    return NextResponse.json({ success: false, snapshots: {}, error: error?.message || 'Erro' }, { status: 500 })
  }
}
