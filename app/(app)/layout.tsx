import Sidebar from '@/components/layout/Sidebar'

// Layout compartilhado das telas logadas (Dashboard, Meta Ads, Integrações, Notificações, Perfil).
//
// O grupo de rotas "(app)" não aparece na URL. Como a Sidebar mora aqui — e não dentro de cada
// página — ela NÃO é desmontada ao trocar de tela: mantém o estado (recolhida/expandida, menu de
// conta aberto, nome do usuário já carregado) e nada pisca na navegação. Cada página renderiza só
// o próprio conteúdo (normalmente um <main>) dentro da área à direita.
//
// Login, registro e a raiz ficam fora do grupo (não têm sidebar).
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-screen bg-gray-50 dark:bg-gray-900">
      <Sidebar />
      <div className="flex-1 flex flex-col overflow-hidden">{children}</div>
    </div>
  )
}
