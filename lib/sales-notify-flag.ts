// Lembra neste navegador que a conta tem acesso a "Notificações", para o item da sidebar já sair
// desenhado na primeira pintura ao recarregar (antes ele só entrava depois da resposta do servidor).
// Só controla a exibição do item: a página e a API continuam conferindo o acesso no servidor.
const STORAGE_KEY = 'vmetrics:sales-notify'

// Roda antes da primeira pintura (ver app/layout.tsx).
export const SALES_NOTIFY_INIT_SCRIPT = `try{if(localStorage.getItem('${STORAGE_KEY}')==='1')document.documentElement.setAttribute('data-sales-notify','1')}catch(e){}`

export function setSalesNotifyFlag(allowed: boolean) {
  if (allowed) document.documentElement.setAttribute('data-sales-notify', '1')
  else document.documentElement.removeAttribute('data-sales-notify')
  try {
    if (allowed) window.localStorage.setItem(STORAGE_KEY, '1')
    else window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Sem persistência — o item volta a aparecer só depois da resposta do servidor.
  }
}

export function applyStoredSalesNotifyFlag() {
  try {
    if (window.localStorage.getItem(STORAGE_KEY) === '1') {
      document.documentElement.setAttribute('data-sales-notify', '1')
    }
  } catch {
    // localStorage indisponível.
  }
}
