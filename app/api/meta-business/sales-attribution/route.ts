import { NextRequest, NextResponse } from 'next/server'
import { getAuthenticatedUserId } from '@/lib/supabase/server'
import { isSalesNotifyUser } from '@/lib/sales-notifications'
import { getSalesAttribution } from '@/lib/sales-attribution'

export const dynamic = 'force-dynamic'

const DAY = /^\d{4}-\d{2}-\d{2}$/

// Colunas Order Bump / Upsell das tabelas do Meta Ads. Mesmo controle de acesso das notificações de
// venda (SALES_NOTIFY_EMAILS): quem não está na lista recebe { allowed: false } e as colunas ficam vazias.
export async function GET(request: NextRequest) {
  const userId = await getAuthenticatedUserId()
  if (!userId) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })
  if (!(await isSalesNotifyUser(userId))) return NextResponse.json({ allowed: false })

  const since = request.nextUrl.searchParams.get('since') || ''
  const until = request.nextUrl.searchParams.get('until') || ''
  if (!DAY.test(since) || !DAY.test(until)) return NextResponse.json({ error: 'Período inválido' }, { status: 400 })

  try {
    return NextResponse.json({ allowed: true, attribution: await getSalesAttribution(userId, since, until) })
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
