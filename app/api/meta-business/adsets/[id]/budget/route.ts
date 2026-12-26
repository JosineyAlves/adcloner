import { NextRequest, NextResponse } from 'next/server'
import { resolveMetaAccessToken } from '@/lib/meta-connections'
import { getAuthenticatedUserId } from '@/lib/supabase/server'
import { startMetricsCapture, startPreviousValuesCapture, recordChangeSnapshot } from '@/lib/change-snapshots'

export const dynamic = 'force-dynamic'

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const adSetId = params.id
    const body = await request.json()
    const { budget, budgetType, daily_budget, lifetime_budget, accountId } = body
    // Ver comentário completo em app/api/meta-business/campaigns/[id]/status/route.ts.
    const userId = await getAuthenticatedUserId()
    if (!userId) {
      return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })
    }
    const accessToken = await resolveMetaAccessToken(request.cookies.get('fb_access_token')?.value, accountId, userId)

    if (!accessToken) {
      return NextResponse.json(
        { error: 'Access token not found' },
        { status: 401 }
      )
    }

    // Validar se o orçamento é válido (mínimo $0.01)
    const budgetValue = budget || daily_budget || lifetime_budget
    if (!budgetValue || budgetValue < 0.01) {
      return NextResponse.json(
        { error: 'Orçamento deve ser pelo menos $0,01' },
        { status: 400 }
      )
    }

    try {
      // Preparar parâmetros para atualização (form-data conforme documentação)
      const formData = new URLSearchParams()
      formData.append('access_token', accessToken)

      if (budgetType === 'daily' || daily_budget) {
        formData.append('daily_budget', Math.round(budgetValue * 100).toString()) // Converter reais para centavos
        formData.append('lifetime_budget', '') // Limpar lifetime budget
      } else if (budgetType === 'lifetime' || lifetime_budget) {
        formData.append('lifetime_budget', Math.round(budgetValue * 100).toString()) // Converter reais para centavos
        formData.append('daily_budget', '') // Limpar daily budget
      }

      console.log('📤 Enviando para Facebook API (AdSet):', {
        adSetId,
        budget: budgetValue,
        budgetType: budgetType || (daily_budget ? 'daily' : 'lifetime'),
        daily_budget: (budgetType === 'daily' || daily_budget) ? Math.round(budgetValue * 100) : '',
        lifetime_budget: (budgetType === 'lifetime' || lifetime_budget) ? Math.round(budgetValue * 100) : ''
      })

      // Números do instante da alteração ("Últ. atualização"): consulta disparada ANTES de aplicar a
      // mudança e gravada só se a Meta confirmar — ver lib/change-snapshots.ts.
      const metricsCapture = startMetricsCapture(adSetId, accessToken)
      const previousCapture = startPreviousValuesCapture(adSetId, accessToken)
      // Espera a leitura do valor ANTERIOR terminar antes de aplicar a mudança (senão a Meta pode devolver já o novo).
      await previousCapture
      // Atualizar orçamento do Ad Set usando POST conforme documentação
      const response = await fetch(
        `https://graph.facebook.com/v23.0/${adSetId}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: formData
        }
      )
      
      // A Graph API praticamente sempre devolve um corpo JSON com o motivo real do erro mesmo
      // quando o status HTTP já é 4xx (ex.: 400 Bad Request) — então o parse do corpo tem que
      // acontecer ANTES de decidir se foi erro, senão a mensagem específica do Facebook se perde
      // e sobra só o genérico "400 Bad Request".
      const responseText = await response.text()
      console.log('📥 Resposta da Facebook API (AdSet):', responseText)

      if (!responseText) {
        console.error('Facebook API returned empty response, status:', response.status, response.statusText)
        return NextResponse.json({ 
          error: response.ok
            ? 'Resposta vazia da API do Facebook'
            : `Erro na API do Facebook: ${response.status} ${response.statusText}`,
          code: response.ok ? 'EMPTY_RESPONSE' : 'FACEBOOK_API_ERROR'
        }, { status: response.ok ? 500 : response.status })
      }

      let data
      try {
        data = JSON.parse(responseText)
      } catch (parseError) {
        console.error('Failed to parse Facebook API response:', parseError)
        console.error('Response text:', responseText)
        return NextResponse.json({ 
          error: response.ok
            ? 'Resposta inválida da API do Facebook'
            : `Erro na API do Facebook: ${response.status} ${response.statusText}`,
          code: response.ok ? 'INVALID_JSON_RESPONSE' : 'FACEBOOK_API_ERROR'
        }, { status: response.ok ? 500 : response.status })
      }
      
      if (data.error) {
        console.error('Facebook API error:', data.error)
        
        // Tratar erros específicos
        if (data.error.code === 4 || data.error.code === 17 || data.error.code === 341) {
          return NextResponse.json(
            { 
              error: 'Limite de alterações de orçamento atingido. Tente novamente em alguns minutos.',
              code: 'RATE_LIMIT'
            },
            { status: 429 }
          )
        }
        
        if (data.error.code === 100) {
          return NextResponse.json(
            { 
              error: 'Orçamento inválido. Verifique o valor e tente novamente.',
              code: 'INVALID_BUDGET'
            },
            { status: 400 }
          )
        }
        
        return NextResponse.json(
          { 
            error: `Erro ao atualizar orçamento: ${data.error.error_user_msg || data.error.message}`,
            code: 'UPDATE_ERROR'
          },
          { status: 400 }
        )
      }

      await recordChangeSnapshot({
        userId,
        accountId,
        entityType: 'adset',
        entityId: adSetId,
        action: 'budget',
        detail: { budget: budgetValue, budgetType: budgetType || (daily_budget ? 'daily' : 'lifetime') },
        metrics: metricsCapture,
        previous: previousCapture
      })

      return NextResponse.json({ 
        success: true, 
        adSetId,
        budget: budgetValue,
        budgetType: budgetType || (daily_budget ? 'daily' : 'lifetime'),
        message: `Orçamento do conjunto atualizado para $${budgetValue.toFixed(2)}`
      })
    } catch (error) {
      console.error('Error updating ad set budget:', error)
      return NextResponse.json(
        { error: 'Failed to update ad set budget' },
        { status: 500 }
      )
    }
  } catch (error) {
    console.error('Meta Business ad set budget error:', error)
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    )
  }
}