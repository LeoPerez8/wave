import assert from "node:assert/strict";
import { test } from "node:test";

import { catalogueOf } from "./index.ts";

// Proper names and references to named pages/features retain their glossary spelling.
const names = [
  "YouTube Music",
  // DJ Jam's name in both languages (docs/spec.md, Glossary).
  "Jam",
  "YT Music",
  "Android Auto",
  "Fila Mágica",
  "Conta Wave",
  "Contas Wave",
  "Wave",
  "YouTube",
  "Spotify",
  "Android",
  "Genius",
  "Shazam",
  "Google",
  "BlackPlayer",
  "Soulseek",
  "Deezer",
  "TalkBack",
  "WhatsApp",
  "Chrome",
  "Edge",
  "Brave",
  "Chromium",
  "MusicBrainz",
  "Wikidata",
  "Wikipedia",
  "Instagram",
  "Wi-Fi",
  "Funk Brasileiro",
  "Samba e Pagode",
  "Forró e Axé",
  "Biblioteca",
  "Início",
  // The Playlists tab, named in a smart playlist's "Mostrar em Playlists" (spec #2420).
  "Playlists",
  "Ajustes",
  "Favoritas",
  "Descobrir",
  "Retrospectiva",
  "Estatísticas",
  "Online",
  "Downloads",
  "Premium",
  "Português",
  "Brasil",
  "English",
  "Leo",
  "Page Up",
  "Page Down",
  "EPs",
  "ISRCs",
  // References inside help text use the control's sentence-case label.
  "Tocando agora",
  "A seguir",
  "Aleatório real",
  "Aleatório inteligente",
  "Aleatório equilibrado",
  "Fechar a janela encerra o Wave",
  "Janela",
  "Buscar online",
  "Buscar",
  "Corrigir músicas online",
  "Letras e tags",
  "Próximos",
  "Equilibrado",
  "Vizinhos",
  "Mixes de artistas",
  "Outras órbitas",
  "Vidro completo",
  "Aparência",
  "Toque e movimento",
  "Escuro",
  "Anterior",
  "Próxima",
  "Nenhum",
  "Letras",
  "Abrir por padrão",
  "Permitir acesso para gerenciar todos os arquivos",
  "Acesso a todos os arquivos",
  "Abrir links compatíveis",
  "Adicionar link",
  "Adicionar",
  "Continuar com o Google",
  "Editar Início",
  "Baixar na melhor qualidade",
  "Tentar novamente",
  "Adicionar à playlist",
  "Aleatório",
  "Baixar",
  "Cemitério",
  "Kotlin",
].sort((a, b) => b.length - a.length);

const strings = (value: unknown, path = ""): [string, string][] =>
  typeof value === "string"
    ? [[path, value]]
    : typeof value === "object" && value !== null
      ? Object.entries(value).flatMap(([key, entry]) => strings(entry, `${path}.${key}`))
      : [];

for (const device of ["phone", "desktop"] as const) {
  test(`the ${device}'s Portuguese catalogue uses sentence case`, () => {
    const violations = strings(catalogueOf("pt-BR", device)).flatMap(([path, text]) => {
      const rest = names
        .reduce((line, name) => line.replaceAll(name, "name"), text)
        .replace(/(^|[.!?…\n]\s*|•\s*)[\p{Ps}\p{Pi}"\s]*\p{Lu}\p{Ll}*/gu, "");
      return /\p{Lu}\p{Ll}/u.test(rest) ? [`${path}: ${text}`] : [];
    });
    assert.deepEqual(violations, []);
  });
}

test("Portuguese labels with values use sentence case and keep Biblioteca capitalized", () => {
  for (const device of ["phone", "desktop"] as const) {
    const text = catalogueOf("pt-BR", device);
    assert.equal(text.playbackText.valueMinutes(15), "15 minutos");
    assert.equal(text.itemActions.releaseDateIs("2026"), "Data de lançamento · 2026");
    assert.equal(text.itemActions.sleepTimerIs("15 min"), "Timer para dormir · 15 min");
    assert.equal(
      text.playbackText.nothingInYourLibraryMatchesValue("Example"),
      "Nenhum resultado na sua Biblioteca para “Example”.",
    );
  }
});

test("timer and restore-default controls share one catalogue entry per label", () => {
  for (const language of ["en", "pt-BR"] as const) {
    const { playbackText, settings } = catalogueOf(language);
    assert.equal(playbackText.endOfTrack, language === "en" ? "End of Track" : "Fim da música");
    assert.equal(
      settings.resetToDefaults,
      language === "en" ? "Restore Defaults" : "Restaurar padrões",
    );
    assert.ok(!("endOfTrack2" in playbackText));
    assert.ok(!("endOfQueue2" in playbackText));
    assert.ok(!("sleepTimer2" in playbackText));
    assert.ok(!("resetToDefault" in settings));
  }
});

test("Version History's log buttons and debug section read in Portuguese", () => {
  const { versionHistory } = catalogueOf("pt-BR");
  assert.equal(versionHistory.exportLogs, "Exportar logs");
  assert.equal(versionHistory.diagnosticsHead, "Diagnósticos");
  assert.equal(versionHistory.freezeJs, "Travar a thread JS por 5 s");
});

test("an album tile reads its year, songs and length aloud in the app's language", () => {
  const en = catalogueOf("en").library;
  const pt = catalogueOf("pt-BR").library;
  assert.equal(en.albumTileLabel(1975, 9, 41), "1975, 9 songs, 41 minutes");
  assert.equal(en.albumTileLabel(undefined, 1, 1), "1 song, 1 minute");
  assert.equal(pt.albumTileLabel(1975, 9, 41), "1975, 9 músicas, 41 minutos");
  assert.equal(pt.albumTileLabel(undefined, 1, 1), "1 música, 1 minuto");
});
