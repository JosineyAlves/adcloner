'use client'

// Gráfico de barras horizontais para as visualizações "Vendas por País/Hora/Dia da Semana" do
// Dashboard — segue o procedimento da skill de dataviz: forma antes de cor. Aqui a pergunta dos
// dados é "magnitude" (quem vendeu mais) sobre uma única métrica, não "identidade" (não faz
// sentido codificar país/hora/dia por cor categórica quando o que importa é comparar tamanho),
// então usa um único hue (a cor de marca) em todas as barras — nunca uma cor por categoria — e a
// leitura vem do comprimento da barra, não da cor. Texto/labels ficam sempre em tokens de tinta
// (cinza), nunca na cor da série, conforme a regra de "texto nunca herda a cor da série".
interface BreakdownDatum {
  label: string
  value: number
  secondaryLabel?: string
  // Gasto e nº de vendas da mesma linha (opcionais). Quando alguma linha traz `cost`, o gráfico mostra
  // ao lado da receita o CPA (gasto ÷ vendas) em vez de uma segunda barra de gasto: a barra dá o
  // tamanho da receita e o CPA diz o quanto custou cada venda daquela linha. Linha que gastou e não
  // vendeu continua visível, marcada como "sem vendas".
  cost?: number
  sales?: number
}

interface BreakdownBarChartProps {
  data: BreakdownDatum[]
  valueFormatter: (value: number) => string
  emptyLabel?: string
  maxItems?: number
  valueLabel?: string // legenda da barra (ex.: "Receita") — só aparece com `cost`
  costLabel?: string // nome do gasto no balão de detalhes (ex.: "Gasto")
}

export default function BreakdownBarChart({
  data,
  valueFormatter,
  emptyLabel = 'Sem dados no período selecionado',
  maxItems,
  valueLabel = 'Receita',
  costLabel = 'Gasto'
}: BreakdownBarChartProps) {
  const hasCost = data.some((d) => (d.cost || 0) > 0)
  // Com gasto, uma linha sem receita mas com gasto continua visível (gastou e não vendeu).
  const sorted = [...data].filter((d) => d.value > 0 || (hasCost && (d.cost || 0) > 0))
  const limited = maxItems ? sorted.slice(0, maxItems) : sorted
  const rest = maxItems ? sorted.slice(maxItems) : []
  const restTotal = rest.reduce((sum, d) => sum + d.value, 0)
  const restCost = rest.reduce((sum, d) => sum + (d.cost || 0), 0)
  const restSales = rest.reduce((sum, d) => sum + (d.sales || 0), 0)

  const rows: BreakdownDatum[] = restTotal > 0 || restCost > 0 ? [...limited, { label: 'Outros', value: restTotal, cost: restCost, sales: restSales }] : limited
  const maxValue = Math.max(...rows.map((d) => d.value), 0)

  if (rows.length === 0) {
    return (
      <div className="flex items-center justify-center h-32 text-sm text-gray-400 dark:text-gray-500">
        {emptyLabel}
      </div>
    )
  }

  return (
    <div className="space-y-2.5">
      {hasCost && (
        <div className="flex items-center gap-1 text-[11px] text-gray-500 dark:text-gray-400">
          <span className="inline-block w-2 h-2 rounded-full bg-brand-500" />
          {valueLabel} · CPA (custo por venda)
        </div>
      )}
      {rows.map((row) => {
        const widthPct = maxValue > 0 ? Math.max((row.value / maxValue) * 100, row.value > 0 ? 2 : 0) : 0
        const cost = row.cost || 0
        const sales = row.sales ?? 0
        const cpa = hasCost && sales > 0 ? cost / sales : null
        const roas = hasCost && cost > 0 ? row.value / cost : null
        const noSales = hasCost && sales <= 0 && row.value <= 0 && cost > 0
        return (
          <div
            key={row.label}
            title={hasCost
              ? `${row.label}\n${valueLabel}: ${valueFormatter(row.value)}\n${costLabel}: ${valueFormatter(cost)}\nVendas: ${Math.round(sales)}${cpa !== null ? `\nCPA: ${valueFormatter(cpa)}` : ''}${roas !== null ? `\nROAS: ${roas.toFixed(2)}` : ''}`
              : `${row.label}: ${valueFormatter(row.value)}`}
            className="group"
          >
            <div className="flex items-center justify-between mb-1 gap-2">
              <span className="text-xs text-gray-600 dark:text-gray-300 truncate">
                {row.label}
                {row.secondaryLabel && (
                  <span className="text-gray-400 dark:text-gray-500"> · {row.secondaryLabel}</span>
                )}
              </span>
              <span className="text-xs font-medium text-gray-900 dark:text-white tabular-nums shrink-0">
                {valueFormatter(row.value)}
                {hasCost && cpa !== null && (
                  <span className="font-normal text-gray-500 dark:text-gray-400"> · CPA {valueFormatter(cpa)}</span>
                )}
                {hasCost && cpa === null && (
                  <span className="font-normal text-amber-600 dark:text-amber-400">
                    {noSales ? ` · sem vendas (gasto ${valueFormatter(cost)})` : ' · CPA —'}
                  </span>
                )}
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-gray-100 dark:bg-gray-700 overflow-hidden">
              <div
                className="h-full rounded-full bg-brand-500 transition-all group-hover:bg-brand-600"
                style={{ width: `${widthPct}%` }}
              />
            </div>
          </div>
        )
      })}
    </div>
  )
}
