import type { upcomingShowsEn } from "./upcomingShowsEn.ts";
export const upcomingShowsPtBr: typeof upcomingShowsEn = {
  title: "Próximos shows",
  new: "Novo",
  hide: "Ocultar este ingresso",
  hidden: "Ingresso oculto",
  soldOut: "Esgotado",
  openAnnouncement: "Abrir anúncio",
  opensAnnouncement: "Abre o anúncio oficial",
  announcementFailed: "Não foi possível abrir o anúncio.",
  goToArtist: "Ir para o artista",
  openTickets: "Abrir ingressos",
  more: (n: number) => (n === 1 ? "Mais 1 show" : `Mais ${n} shows`),
  opensTickets: "Abre a página de ingressos",
  openFailed: "Não foi possível abrir a página de ingressos.",
};
