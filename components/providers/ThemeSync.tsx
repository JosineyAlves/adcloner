'use client'

import { useEffect, useLayoutEffect } from 'react'
import { applyStoredTheme } from '@/lib/theme'
import { applyStoredSalesNotifyFlag } from '@/lib/sales-notify-flag'

const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

// Reaplica o tema salvo depois da hidratação: se o React precisar recriar a árvore no cliente,
// ele devolve ao <html> a classe padrão (`dark`) e apaga o que o script inicial fez.
export default function ThemeSync() {
  useIsomorphicLayoutEffect(() => {
    applyStoredTheme()
    applyStoredSalesNotifyFlag()
  }, [])
  return null
}
