import { NextRequest, NextResponse } from 'next/server'
import { getFxRates } from '@/lib/fx'

export const dynamic = 'force-dynamic'

// GET /api/fx?currencies=USD,EUR&since=2026-10-01&until=2026-10-07
// -> { success, rates: { USD: { average, latest, asOf, days } } }
// Moedas sem cotação disponível não aparecem em `rates` (a tela mostra o valor na moeda nativa).
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const currencies = (searchParams.get('currencies') || '')
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean)
      .slice(0, 10)
    const rates = await getFxRates(currencies, searchParams.get('since'), searchParams.get('until'))
    return NextResponse.json({ success: true, rates })
  } catch (error: any) {
    console.error('[api/fx] erro:', error)
    return NextResponse.json({ success: false, rates: {}, error: error?.message || 'Erro ao buscar cotações' }, { status: 500 })
  }
}
