'use client'

import { useEffect } from 'react'
import { setSalesNotifyFlag } from '@/lib/sales-notify-flag'

// Uma consulta por carregamento do site: a Sidebar remonta a cada navegação.
let checked = false

// Confere se o usuário logado está em SALES_NOTIFY_EMAILS (GET /api/notifications?access=1) e
// atualiza a marca que mostra ou esconde "Notificações". Se a consulta falhar, mantém a última.
export function useSalesNotifyAccess() {
  useEffect(() => {
    if (checked) return
    fetch('/api/notifications?access=1', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return
        checked = true
        setSalesNotifyFlag(d.allowed === true)
      })
      .catch(() => {})
  }, [])
}
