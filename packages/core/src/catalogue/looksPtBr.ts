import type { looksEn } from "./looksEn.ts";

export const looksPtBr: typeof looksEn = {
  yourLooks: "Seus visuais",
  save: "Salvar",
  saveHint: "Salva sua Aparência como um visual",
  saveTitle: "Salvar visual",
  name: "Nome do visual",
  nameTooLong: "Use até 40 caracteres.",
  suggestedName: (number: number) => `Visual ${number}`,
  nameLimit: "Até 40 caracteres",
  publishToo: "Publicar também",
  publishTooLine: "Qualquer pessoa no Wave poderá aplicar",
  cancel: "Cancelar",
  apply: "Aplicar",
  delete: "Apagar",
  look: (name: string) => `Visual, ${name}`,
  lookHint: "Mostra uma prévia. Toque e segure para mais opções.",
  previewing: (name: string) => `Prévia de ${name}`,
  saved: (name: string) => `${name} salvo`,
  update: (name: string) => `Atualizar ${name}`,
  saveAsNew: "Salvar como novo",
  updateQuestion: (name: string) =>
    `Atualizar ${name} com suas mudanças ou salvá-las como um novo visual?`,
  updated: (name: string) => `${name} atualizado`,
  youChanged: (name: string) => `Você mudou ${name}`,
  groups: {
    mode: "modo",
    theme: "tema",
    pageGradient: "cor no topo",
    glass: "vidro",
    icon: "ícone",
  },
  differs: (groups: readonly string[]) => {
    const list =
      groups.length === 1
        ? `${groups[0]}`
        : `${groups.slice(0, -1).join(", ")} e ${groups.at(-1)}`;
    const line = `${list} ${groups.length === 1 ? "diferente" : "diferentes"} do salvo.`;
    return line.charAt(0).toLocaleUpperCase("pt-BR") + line.slice(1);
  },
  undoChanges: "Desfazer mudanças",
  undoHint: "Aplica de novo o visual salvo",
  alsoInCommunity: "Também atualiza nos visuais da comunidade.",
  applied: "Aplicado",
  changed: "Alterado",
  publishedState: "Publicado",
  current: "Atual",
  notSaved: "Não salvo",
  currentLook: "Aparência atual, não salva",
  deleted: (name: string) => `${name} apagado`,
  publish: "Publicar",
  unpublish: "Despublicar",
  publishTitle: "Publicar visual",
  publishNotice:
    "Qualquer pessoa que usa o Wave vai poder encontrar e aplicar este visual. Ele mostra seu nome e foto do Google.",
  published: (name: string) => `${name} publicado`,
  unpublished: (name: string) => `${name} despublicado`,
  publishLimitTitle: "Visuais publicados demais",
  publishLimit: (max: number) => `Você pode ter ${max} visuais publicados. Despublique um antes.`,
  publishRefused: (max: number) => `Não publicado: você já tem ${max} visuais publicados.`,
  communityLooks: "Visuais da comunidade",
  seeAll: "Ver tudo",
  by: (author: string) => `De ${author}`,
  communityLook: (name: string, author: string | null) =>
    author === null ? `Visual, ${name}` : `Visual, ${name}, de ${author}`,
  communityHint: "Mostra uma prévia.",
  galleryOffline: "Não foi possível carregar os visuais da comunidade. Confira sua conexão.",
  galleryEmpty: "Nenhum visual publicado ainda.",
  loadMore: "Carregar mais",
  retry: "Tentar de novo",
  loading: "Carregando…",
  mostApplied: "Os mais aplicados primeiro",
};
