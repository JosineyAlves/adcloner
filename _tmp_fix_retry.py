files = [
    {
        "path": "app/api/meta-business/campaigns/route.ts",
        "ids_var": "campaignIds",
        "row_label": "campanha(s)",
        "create_fn": "createCampaignInsightsBatch",
        "old_marker": "        console.log(`📈 Buscando insights para ${campaignIds.length} campanhas em ${Math.ceil(insightsBatch.length / 50)} lotes`)\n        \n        // PASSO 3: Processar campanhas com insights\n",
    },
    {
        "path": "app/api/meta-business/adsets/route.ts",
        "ids_var": "adSetIds",
        "row_label": "ad set(s)",
        "create_fn": "createAdSetInsightsBatch",
        "old_marker": "        console.log(`📈 Buscando insights para ${adSetIds.length} ad sets em ${Math.ceil(insightsBatch.length / 50)} lotes`)\n        \n        // PASSO 3: Processar ad sets com insights\n",
    },
    {
        "path": "app/api/meta-business/ads/route.ts",
        "ids_var": "adIds",
        "row_label": "ad(s)",
        "create_fn": "createAdInsightsBatch",
        "old_marker": "        console.log(`📈 Buscando insights para ${adIds.length} ads em ${Math.ceil(insightsBatch.length / 50)} lotes`)\n        \n        // PASSO 3: Processar ads com insights\n",
    },
]

RETRY_TMPL = """{old_marker}
        // Retry pontual: um sub-request especifico dentro de um lote de batch pode falhar
        // (code != 200) por um motivo transitorio, independente do lote inteiro ter tido HTTP 200 —
        // isso e mais provavel aqui do que em campanhas porque contas costumam ter muito mais
        // {row_label} do que campanhas, entao ha mais lotes e mais sub-requests individuais que
        // podem falhar. Antes desta correcao, uma falha assim virava silenciosamente uma linha
        // zerada (so um console.warn), sem nenhuma nova tentativa — daí a metrica "sumida" so
        // aparecer em uma parte dos ad sets/ads, nunca nas campanhas.
        const failedInsightsIndexes = insightsResponses
          .map((r, idx) => (r.code !== 200 ? idx : -1))
          .filter((idx) => idx !== -1)

        if (failedInsightsIndexes.length > 0) {{
          console.warn(`⚠️ ${{failedInsightsIndexes.length}} {row_label} com erro no lote de insights, tentando novamente...`)
          const retryIds = failedInsightsIndexes.map((idx) => {ids_var}[idx])
          await new Promise((resolve) => setTimeout(resolve, 500))
          const retryBatch = facebookBatchAPI.{create_fn}(retryIds, datePreset, since || undefined, until || undefined, metricIds)
          const { responses: retryResponses } = await facebookBatchAPI.makeBatchRequest(retryBatch, accessToken)
          failedInsightsIndexes.forEach((originalIdx, i) => {{
            if (retryResponses[i]) insightsResponses[originalIdx] = retryResponses[i]
          }})
          const stillFailingCount = failedInsightsIndexes.filter((idx) => insightsResponses[idx].code !== 200).length
          if (stillFailingCount > 0) {{
            console.warn(`⚠️ ${{stillFailingCount}} {row_label} continuam com erro apos nova tentativa — serao exibidos com metricas zeradas.`)
          }}
        }}

"""

for entry in files:
    path = entry["path"]
    with open(path, "r", encoding="utf-8") as f:
        content = f.read()
    old = entry["old_marker"]
    assert content.count(old) == 1, f"{path}: marker count {content.count(old)}"
    new = RETRY_TMPL.format(
        old_marker=old.rstrip("\n"),
        row_label=entry["row_label"],
        ids_var=entry["ids_var"],
        create_fn=entry["create_fn"],
    )
    content = content.replace(old, new, 1)
    with open(path, "w", encoding="utf-8") as f:
        f.write(content)

print("ok")
