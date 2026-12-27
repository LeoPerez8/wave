import type { arrangementEn } from "./arrangementEn.ts";

export const arrangementPtBr: typeof arrangementEn = {
  remove: (title: string, from: string) => `Remover ${title} ${from}`,
  removeAction: (from: string) => `Remover ${from}`,
  add: (title: string, to: string) => `Adicionar ${title} ${to}`,
  moveUp: "Mover para cima",
  moveDown: "Mover para baixo",
  done: "OK",
  home: { from: "do Início", to: "ao Início" },
  discover: { from: "de Descobrir", to: "a Descobrir" },
  library: { from: "da tela da Biblioteca", to: "à tela da Biblioteca" },
  tabBar: { from: "da barra de abas", to: "à barra de abas" },
  songMenu: { from: "dos atalhos", to: "aos atalhos" },
  otherActions: "Outras ações",
  songMenuNote:
    "Escolha até cinco atalhos para o topo do menu da música. Arraste para reordenar. As outras ações continuam na lista.",
  editTabBar: "Editar barra de abas",
  notInTabBar: "Fora da barra de abas",
  tabBarNote:
    "Início fica em primeiro, e Buscar mantém seu próprio botão no fim. Cabem até cinco abas.",
};
