import { nativePtBr } from "./nativePtBr.ts";
import type { recognizedSongsEn } from "./recognizedSongsEn.ts";

export const recognizedSongsPtBr: typeof recognizedSongsEn = {
  title: nativePtBr.recognizedSongs,
  remove: "Remover",
  clearHistory: "Limpar histórico",
  clearQuestion: "Limpar músicas reconhecidas?",
  clearMessage:
    "Todas as músicas que o Wave reconheceu neste celular saem desta lista. Sua Biblioteca não muda.",
  seeRecognizedSongs: "Ver músicas reconhecidas",
};
