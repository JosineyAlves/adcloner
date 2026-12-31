export type Theme = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'vmetrics:theme'

// Cor da barra do navegador/PWA em cada tema (fundo da página).
export const THEME_COLORS: Record<Theme, string> = { light: '#fafafa', dark: '#121212' }

// Roda antes da primeira pintura, para não piscar o tema errado. Escuro é o padrão.
export const THEME_INIT_SCRIPT = `try{if(localStorage.getItem('${THEME_STORAGE_KEY}')==='light'){document.documentElement.classList.remove('dark');var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute('content','${THEME_COLORS.light}')}}catch(e){}`

export function applyTheme(theme: Theme) {
  document.documentElement.classList.toggle('dark', theme === 'dark')
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[theme])
}

export function applyStoredTheme() {
  try {
    applyTheme(window.localStorage.getItem(THEME_STORAGE_KEY) === 'light' ? 'light' : 'dark')
  } catch {
    // localStorage indisponível — segue no escuro.
  }
}
