import type { looksEn } from "./looksEn.ts";

export const looksPtBr: typeof looksEn = {
  yourLooks: "Seus visuais",
  save: "Salvar",
  saveHint: "Salva sua Aparência como um visual",
  saveTitle: "Salvar visual",
  name: "Nome do visual",
  nameTooLong: "Use até 40 caracteres.",
  cancel: "Cancelar",
  apply: "Aplicar",
  delete: "Apagar",
  look: (name: string) => `Visual, ${name}`,
  lookHint: "Mostra uma prévia. Toque e segure para apagar.",
  previewing: (name: string) => `Prévia de ${name}`,
  saved: (name: string) => `${name} salvo`,
  deleted: (name: string) => `${name} apagado`,
};
