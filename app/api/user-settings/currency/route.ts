import { NextRequest, NextResponse } from 'next/server'
import { getUserSetting, saveUserSetting } from '@/lib/column-preferences'
import { getAuthenticatedUserId } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

// Moeda de exibição (USD/BRL) + cotação manual + ajuste %, por usuário — assim a escolha acompanha
// a conta em qualquer navegador/dispositivo. O localStorage continua como cópia rápida (ver
// contexts/CurrencyContext.tsx). Mesma identidade das demais rotas: sessão do vmetrics (Supabase Auth).

const KEY = 'currency'

export async function GET() {
  try {
    const userId = await getAuthenticatedUserId()
    if (!userId) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })

    const settings = await getUserSetting(userId, KEY)
    return NextResponse.json({ settings })
  } catch (error: any) {
    console.error('Erro ao buscar moeda de exibição:', error)
    return NextResponse.json({ error: error.message || 'Erro interno' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const userId = await getAuthenticatedUserId()
    if (!userId) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })

    const body = await request.json()
    const s = body?.settings ?? {}

    // Só grava campos conhecidos e já normalizados (nada de JSON arbitrário do cliente).
    const clean = {
      displayCurrency: s.displayCurrency === 'BRL' ? 'BRL' : 'USD',
      rateMode: s.rateMode === 'manual' ? 'manual' : 'auto',
      manualRate: typeof s.manualRate === 'number' && isFinite(s.manualRate) && s.manualRate > 0 ? s.manualRate : null,
      adjustPct: typeof s.adjustPct === 'number' && isFinite(s.adjustPct) ? Math.max(-50, Math.min(100, s.adjustPct)) : 0
    }

    await saveUserSetting(userId, KEY, clean)
    return NextResponse.json({ success: true })
  } catch (error: any) {
    console.error('Erro ao salvar moeda de exibição:', error)
    return NextResponse.json({ error: error.message || 'Erro interno' }, { status: 500 })
  }
}
