# Language

Part of [Wave's spec](../spec.md), which has the glossary and the map of sections.

## Language

Wave speaks English and Brazilian Portuguese (pt-BR). This spec quotes UI text in English; only the glossary below holds Portuguese.

### Languages, the catalogue and the check

- Wave has two languages: English (`en`), the default and the fallback, and Brazilian Portuguese (`pt-BR`), on for everyone since #789. There is no switch inside Wave: a phone in Portuguese, or Wave set to Português in Android's per-app list, reads Wave in Portuguese.
- The language follows the phone: Android's per-app language for Wave when one is set, else the system's languages, read through the native layer, never from Hermes' default `Intl` locale. The first language in that list that Wave has wins: any Portuguese (`pt-BR`, `pt-PT`, `pt`) is `pt-BR`, English is `en`, and no match at all is `en`. Native text (notifications, the launcher shortcuts) resolves the same way, before JS starts too.
- The text lives in Core's catalogue, one object per language, and a phrase missing in Portuguese fails the type check. Portuguese's singular covers 0 and 1, with an explicit zero form where it reads better ("Nenhuma música"). Wave never uses `Intl.PluralRules`, `Intl.DisplayNames`, `Intl.ListFormat` or `Intl.RelativeTimeFormat`, which Hermes doesn't ship.
- Android 13+ lists exactly English and Português (Brasil) in Wave's per-app language settings. A change of language updates Wave in place, without restarting the Activity or touching playback, the queue or position.
- Every screen reads from the catalogue. Log text and internal errors stay in English and out of it, a download's failure cause (the error behind it, under the failed song) included.
- **The check.** The untranslated-text check, run by the app's and Core's tests, fails on any literal UI text outside the catalogue. `docs/untranslated-text-check.md` says what it reads and how a line is exempted.
- The catalogue holds only text an app shows: CI's static checks fail on an entry nothing reads (`docs/unused-strings-check.md`).
- **Names Wave creates** are written in the language it's in at the time and never rewritten: a Discover mix saved as a playlist, a new playlist's "New Playlist" ("Nova playlist"), and YT Music's and Spotify's Liked Songs ("Músicas curtidas") when imported. "Unknown song", for a play whose song left no title, shows in the app's language.
- Portuguese month and weekday names are lower case mid-sentence ("Em outubro de 2026, você ouviu por") and capitalised at the start of a title or header ("Outubro de 2026", "Segunda-feira").

### Voice and brand names

- The pt-BR voice follows Apple Music in Brazilian Portuguese: short and neutral, infinitive verbs on buttons and menu items ("Reproduzir", "Adicionar à fila"), "você" only when a sentence needs it, no slang. Where Apple Music pt-BR has a term for the same thing, Wave uses it (Biblioteca, Buscar, Início, Fila, Aleatório).
- pt-BR writes everything in sentence case, buttons, menu items and page titles included ("Adicionar à playlist", "Ir para o álbum", "Tentar novamente"), on the phone and the computer, as Apple Music does in Portuguese; English keeps its Title Case ("Add to Playlist"). Only the first word of a label or sentence is capitalised, and names keep theirs mid-sentence: brand names, the pages and places Wave names (Biblioteca, Início, Ajustes, Cemitério, Tocando agora, A seguir) and a control a help text quotes, written as its own label ("Com Baixar na melhor qualidade desativado"). A test checks both Portuguese catalogues. A label and the same label with a value share one entry.
- Brand names are never translated: **Wave, YouTube Music, YT Music, Spotify, Android Auto, Genius, Shazam**, and the other product names Wave shows (Google, BlackPlayer, Deezer, TalkBack). A playlist named "Shazam" keeps its name, as any playlist does.
- Wave's own feature names are translated (Fila Mágica, Descobrir, Mixes de artistas, Retrospectiva, Estatísticas).
- Song, album, artist and playlist names, genre tags, lyrics and anything YouTube Music, Spotify, Genius or Shazam return are shown as they come, never translated by Wave's catalogue. Two exceptions go through Google Translate: lyrics while Translate is on (see "Lyrics translation"), and Genius's description of a song and its annotations' text with the app in Brazilian Portuguese (see "Genius About" and "Genius annotations").
- Version History's debug-only Diagnostics section reads from the catalogue like every other page; the dev screens stay in English.

### Glossary (English – Brazilian Portuguese)

Every translation ticket follows it, so one English term always gets the same Portuguese. Leo approved it unchanged on 29 October 2026 (#789); terms added by later tickets are part of it. A term written as a noun and as an action has both forms; a plural follows the singular. `<x>` stands for a name or a count filled in.

| English                                                                         | pt-BR                                                                           |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| **Spec glossary**                                                               |                                                                                 |
| Track                                                                           | Faixa (in the UI a track is a "song": Música)                                   |
| Song / Songs                                                                    | Música / Músicas                                                                |
| Graveyard                                                                       | Cemitério                                                                       |
| Collaborative playlist / Collaborative                                          | Playlist colaborativa / Colaborativa                                            |
| Member / Members                                                                | Membro / Membros                                                                |
| Owner                                                                           | Dono                                                                            |
| Make Collaborative                                                              | Tornar colaborativa                                                             |
| Invite                                                                          | Convidar                                                                        |
| End Collaboration                                                               | Encerrar colaboração                                                            |
| Leave Playlist                                                                  | Sair da playlist                                                                |
| Join                                                                            | Entrar                                                                          |
| Wave account                                                                    | Conta Wave                                                                      |
| Public profile                                                                  | Perfil público                                                                  |
| Keep Public / Make Private                                                      | Manter público / Deixar privado                                                 |
| Recording key                                                                   | Chave de gravação                                                               |
| Missing song                                                                    | Música ausente                                                                  |
| Smart playlist                                                                  | Playlist inteligente                                                            |
| In Library                                                                      | Na Biblioteca                                                                   |
| Artist sections (the artist page's tab bar, as TalkBack names it)               | Seções do artista                                                               |
| Discography (the artist page's tab of releases)                                 | Discografia                                                                     |
| All (Discography's pill for every kind of release)                              | Tudo                                                                            |
| Your albums (the artist page In Library tab's shelf)                            | Seus álbuns                                                                     |
| Your songs · 23 (its songs heading)                                             | Suas músicas · 23                                                               |
| Awards · 9 (About's awards, with the count of wins)                             | Prêmios · 9                                                                     |
| 3 wins (an award's wins)                                                        | 3 vitórias                                                                      |
| Source: Wikidata                                                                | Fonte: Wikidata                                                                 |
| non-D (non-downloaded)                                                          | Não baixada                                                                     |
| Unsearched entry                                                                | Entrada não buscada                                                             |
| Unavailable entry                                                               | Entrada indisponível                                                            |
| Album / Albums                                                                  | Álbum / Álbuns                                                                  |
| Credit                                                                          | Crédito                                                                         |
| Artist / Artists                                                                | Artista / Artistas                                                              |
| Primary artist                                                                  | Artista principal                                                               |
| Go to Artist                                                                    | Ir para o artista                                                               |
| Album artist                                                                    | Artista do álbum                                                                |
| Genre / Genres                                                                  | Gênero / Gêneros                                                                |
| Brazilian Funk                                                                  | Funk Brasileiro                                                                 |
| MPB                                                                             | MPB                                                                             |
| Samba & Pagode                                                                  | Samba e Pagode                                                                  |
| Sertanejo                                                                       | Sertanejo                                                                       |
| Forró & Axé                                                                     | Forró e Axé                                                                     |
| Style                                                                           | Estilo                                                                          |
| Folder                                                                          | Pasta                                                                           |
| Playlist / Playlists                                                            | Playlist / Playlists                                                            |
| Scan root (Music folders)                                                       | Pasta de música (Pastas de música)                                              |
| Excluded folder                                                                 | Pasta excluída                                                                  |
| Library scan                                                                    | Verificação da biblioteca                                                       |
| Voice note                                                                      | Mensagem de voz                                                                 |
| Recording (a voice or call recording)                                           | Gravação                                                                        |
| Skip voice notes and recordings                                                 | Ignorar mensagens de voz e gravações                                            |
| Library Health                                                                  | Saúde da biblioteca                                                             |
| In order (a song with no counted problem)                                       | Em ordem                                                                        |
| Leave as Is / Left as Is                                                        | Deixar como está / Deixadas como estão                                          |
| Duplicates (two files of one recording on one album)                            | Duplicadas                                                                      |
| Music Videos (Library files that are a music video, original found)             | Videoclipes                                                                     |
| Swap for the Original                                                           | Trocar pela original                                                            |
| Play context                                                                    | Contexto de reprodução                                                          |
| Queue                                                                           | Fila                                                                            |
| Up Next                                                                         | A Seguir                                                                        |
| Shuffle kind                                                                    | Tipo de aleatório                                                               |
| Real Shuffle                                                                    | Aleatório real                                                                  |
| Smart Shuffle                                                                   | Aleatório inteligente                                                           |
| Even Shuffle                                                                    | Aleatório equilibrado                                                           |
| Shuffle Favorites (shortcut)                                                    | Favoritas no aleatório                                                          |
| Magic Queue                                                                     | Fila Mágica                                                                     |
| Taste profile                                                                   | Perfil de gosto                                                                 |
| Candidate catalog                                                               | Catálogo de candidatas                                                          |
| Artist graph                                                                    | Grafo de artistas                                                               |
| Recommendation snapshot                                                         | Retrato das recomendações                                                       |
| Play event                                                                      | Evento de reprodução                                                            |
| Counted play / Plays                                                            | Reprodução contada / Reproduções                                                |
| Recap                                                                           | Retrospectiva                                                                   |
| Sidecar                                                                         | Arquivo .lrc ao lado                                                            |
| Favorite (a starred song) / Favorites                                           | Favorita / Favoritas                                                            |
| Artist image                                                                    | Imagem do artista                                                               |
| Artist photo / Artist photos                                                    | Foto do artista / Fotos de artistas                                             |
| Now Playing                                                                     | Tocando agora                                                                   |
| Mini player                                                                     | Miniplayer                                                                      |
| Toast                                                                           | Aviso                                                                           |
| Phone ("this phone", "your other phones")                                       | Celular                                                                         |
| YT Music song                                                                   | Música do YT Music                                                              |
| Recognize                                                                       | Reconhecer                                                                      |
| Search in Wave (Recognize's result)                                             | Buscar no Wave                                                                  |
| Go to Suggestions                                                               | Ir para sugestões                                                               |
| Follow suggestion / Suggested (Settings › Followed Artists)                     | Sugestão para seguir / Sugestões                                                |
| Suggestion dismissed (toast after a follow suggestion's ×)                      | Sugestão dispensada                                                             |
| Added to Queue / Added N songs to Queue (toast)                                 | Adicionada à fila / N músicas adicionadas à fila                                |
| Removed from Queue / N songs removed from Queue (toast)                         | Removida da fila / N músicas removidas da fila                                  |
| Playing Next / Playing N songs next (toast)                                     | Será reproduzida a seguir / N músicas serão reproduzidas a seguir               |
| **Welcome tour**                                                                |                                                                                 |
| Bring your music                                                                | Traga suas músicas                                                              |
| Turn On                                                                         | Ativar                                                                          |
| Turn On YT Music                                                                | Ativar YT Music                                                                 |
| From Spotify / From YT Music                                                    | Do Spotify / Do YT Music                                                        |
| Importing…                                                                      | Importando…                                                                     |
| Continue / Not Now                                                              | Continuar / Agora não                                                           |
| **Tabs**                                                                        |                                                                                 |
| Home                                                                            | Início                                                                          |
| Library                                                                         | Biblioteca                                                                      |
| Search                                                                          | Buscar                                                                          |
| Playlists, Artists, Albums, Songs, Genres, Favorites (as tabs and Library rows) | Playlists, Artistas, Álbuns, Músicas, Gêneros, Favoritas                        |
| **Settings pages**                                                              |                                                                                 |
| Settings                                                                        | Ajustes                                                                         |
| Library                                                                         | Biblioteca                                                                      |
| Appearance                                                                      | Aparência                                                                       |
| Touch and motion                                                                | Toque e movimento                                                               |
| Cover gestures                                                                  | Gestos na capa                                                                  |
| Layout                                                                          | Layout                                                                          |
| Swipe actions                                                                   | Ações de deslizar                                                               |
| Playback                                                                        | Reprodução                                                                      |
| Listening History                                                               | Histórico de ouvidas                                                            |
| Lyrics and tags                                                                 | Letras e tags                                                                   |
| Downloads                                                                       | Downloads                                                                       |
| Accounts                                                                        | Contas                                                                          |
| Layout › Home, Library, Playlists                                               | Início, Biblioteca, Playlists                                                   |
| Layout › Tab bar                                                                | Barra de abas                                                                   |
| Layout › Now Playing                                                            | Tocando agora                                                                   |
| **Home sections**                                                               |                                                                                 |
| Discover                                                                        | Descobrir                                                                       |
| In your orbit                                                                   | Na sua órbita                                                                   |
| Made for you                                                                    | Feitas pra você                                                                 |
| Other orbits                                                                    | Outras órbitas                                                                  |
| Choose People (Other orbits)                                                    | Escolher pessoas                                                                |
| From your library                                                               | Da sua Biblioteca                                                               |
| Community playlists                                                             | Playlists da comunidade                                                         |
| Recently added                                                                  | Adicionadas recentemente                                                        |
| Recently played                                                                 | Tocadas recentemente                                                            |
| Most played                                                                     | Mais tocadas                                                                    |
| Most played albums                                                              | Álbuns mais tocados                                                             |
| Most played artists                                                             | Artistas mais tocados                                                           |
| Favorites                                                                       | Favoritas                                                                       |
| Stats                                                                           | Estatísticas                                                                    |
| Edit Home                                                                       | Editar Início                                                                   |
| **Wave features**                                                               |                                                                                 |
| Magic Queue                                                                     | Fila Mágica                                                                     |
| Throwbacks (smart playlists, one per step)                                      | Lembranças                                                                      |
| Throwbacks · 1 year ago (a step's name)                                         | Lembranças · há 1 ano                                                           |
| 1 year ago (a step's Home card title)                                           | Há 1 ano                                                                        |
| Week of Dec 16–22, 2025 (a step's line)                                         | Semana de 16–22 dez 2025                                                        |
| Just arrived (smart playlist)                                                   | Chegaram há pouco                                                               |
| Added in the last 30 days (Just arrived's line)                                 | Adicionadas nos últimos 30 dias                                                 |
| New releases for you (smart playlist)                                           | Lançamentos pra você                                                            |
| Every day · from your top 20 artists (New releases for you's line)              | Todo dia · dos seus 20 artistas                                                 |
| Single · Dec 12 (a release's line)                                              | Single · 12 dez                                                                 |
| Global top (smart playlist)                                                     | Top global                                                                      |
| Every week · YouTube Music's chart (Global top's line)                          | Toda semana · parada do YouTube Music                                           |
| Getting the chart… (Global top before its first read)                           | Buscando a parada…                                                              |
| Needs YouTube Music (a smart playlist's switch, YT Music off)                   | Precisa do YouTube Music                                                        |
| Forgotten favorites (smart playlist)                                            | Favoritas esquecidas                                                            |
| Not played for 6 months or more (Forgotten favorites' line)                     | Sem tocar há 6 meses ou mais                                                    |
| Never played (smart playlist)                                                   | Nunca tocadas                                                                   |
| Every day · 50 never played (Never played's line)                               | Todo dia · 50 nunca tocadas                                                     |
| Smart playlists (Playlists' card of switches)                                   | Playlists inteligentes                                                          |
| Show in Playlists / Remove from Playlists (a smart playlist's menu)             | Mostrar em Playlists / Tirar de Playlists                                       |
| Rules · Edit Rules                                                              | Regras · Editar regras                                                          |
| Restore Original                                                                | Voltar ao original                                                              |
| Songs that match: All rules / Any rule                                          | Entram as músicas que atendem a: Todas as regras / Qualquer uma                 |
| Add Rule                                                                        | Adicionar regra                                                                 |
| The song / Your listening (groups)                                              | A música / Seu uso                                                              |
| Favorite · Last played · Date added · Genre · Artist · Album (rule fields)      | Favorita · Última reprodução · Data de adição · Gênero · Artista · Álbum        |
| Release date · Duration · File quality · Plays                                  | Data de lançamento · Duração · Qualidade do arquivo · Reproduções               |
| More than · In the last · Never played (a time rule)                            | Há mais de · Nos últimos · Nunca tocada                                         |
| Is · Is not · and 4 more (a list rule)                                          | É · Não é · e mais 4                                                            |
| Lossless · Below · From (File quality)                                          | Sem perdas · Abaixo de · A partir de                                            |
| All time · Last 30 days · Last 90 days · This year (Plays)                      | Desde sempre · Últimos 30 dias · Últimos 90 dias · Este ano                     |
| Limit · No limit · Keep the                                                     | Limite · Sem limite · Ficam as                                                  |
| Most played · Least played · Most recently added (a limit keeps)                | Mais tocadas · Menos tocadas · Adicionadas mais recentemente                    |
| Played longest ago · Random                                                     | Tocadas há mais tempo · Aleatórias                                              |
| Favorite · played more than 3 months ago (a ✦ line)                             | Favorita · tocada há mais de 3 meses                                            |
| Discard your changes? / Keep Editing                                            | Descartar as alterações? / Continuar editando                                   |
| This playlist uses a newer rule · See Updates                                   | Esta playlist usa uma regra mais nova · Ver atualizações                        |
| 3 missing (a count line)                                                        | 3 ausentes                                                                      |
| Remove · Remove from This Playlist (swipe, menu)                                | Tirar · Tirar desta playlist                                                    |
| Removed from `<playlist>` (toast, with Undo)                                    | Tirada de `<playlist>`                                                          |
| Removed from This Playlist (menu, list)                                         | Tiradas desta playlist                                                          |
| Removed on `<date>`                                                             | Tirada em `<data>`                                                              |
| Restore / Empty List / Empty the list?                                          | Restaurar / Esvaziar lista / Esvaziar a lista?                                  |
| All these songs can come back to `<playlist>`.                                  | Todas estas músicas podem voltar para `<playlist>`.                             |
| Can't remove more songs from `<playlist>`. Restore some first.                  | Não dá para tirar mais músicas de `<playlist>`. Restaure algumas antes.         |
| DJ                                                                              | DJ                                                                              |
| Magic Queue · from DJ                                                           | Fila Mágica · de DJ                                                             |
| Magic Queue · <Name>'s orbit                                                    | Fila Mágica · órbita de <Nome>                                                  |
| A queue made from the artists you pick (DJ card)                                | Uma fila feita dos artistas que você escolher                                   |
| Pick artists (DJ card)                                                          | Escolher artistas                                                               |
| and <x> more (DJ card selection)                                                | e mais <x> (seleção do cartão DJ)                                               |
| <x> selections (DJ card selection, when no name fits)                           | <x> seleções (seleção do cartão DJ, quando nenhum nome cabe)                    |
| Jam with <names> and <x> more (DJ card in Jam)                                  | Jam com <nomes> e mais <x> (cartão DJ em Jam)                                   |
| Jam with <x> people (DJ card in Jam, when no name fits)                         | Jam com <x> pessoas (cartão DJ em Jam, quando nenhum nome cabe)                 |
| Magic Queue · Jam with <names> (Up Next over a Jam; the owner as you)           | Fila Mágica · Jam com <nomes> (o dono como você)                                |
| Person, <name> (Jam's people grid for screen readers)                           | Pessoa, <nome>                                                                  |
| Pick 2 to 6 people (Jam)                                                        | Escolha de 2 a 6 pessoas                                                        |
| Queue · <day month> (a saved queue's name)                                      | Fila · <dia> de <mês>                                                           |
| Magic Queue · <seed> (a saved Magic Queue's name)                               | Fila Mágica · <origem>                                                          |
| Saved <name> (toast)                                                            | <nome> salva                                                                    |
| Search artists and albums (DJ)                                                  | Buscar artistas e álbuns                                                        |
| Genre, <family> (DJ tile for screen readers)                                    | Gênero, <família>                                                               |
| Artists, albums (DJ's search field)                                             | Artistas, álbuns                                                                |
| No artists or albums match.                                                     | Nenhum artista ou álbum encontrado.                                             |
| Adjust (DJ)                                                                     | Ajustar                                                                         |
| Artist variety                                                                  | Variedade de artistas                                                           |
| Same artists, Close, Balanced, Wide, Wander (Artist variety)                    | Mesmos artistas, Próximos, Equilibrado, Amplo, Explorar                         |
| New music                                                                       | Novas músicas                                                                   |
| All familiar, Mostly familiar                                                   | Só conhecidas, Quase só conhecidas                                              |
| More familiar, Balanced                                                         | Mais conhecidas, Equilibrado                                                    |
| Mostly new, All new                                                             | Mais novidades, Só novidades                                                    |
| <x>% of the songs are new to you. (DJ, New music's note)                        | <x>% das músicas são novas para você.                                           |
| Default (DJ's summary when no setting changed)                                  | Padrão                                                                          |
| Your selection · <x> (DJ)                                                       | Sua seleção · <x>                                                               |
| Tap artists to start (DJ)                                                       | Toque em artistas para começar                                                  |
| Remove <x> (a mark of DJ's selection row, for screen readers)                   | Remover <x>                                                                     |
| New to you (DJ, an artist the Library doesn't have)                             | Novo para você                                                                  |
| Discover                                                                        | Descobrir                                                                       |
| Artist mixes                                                                    | Mixes de artistas                                                               |
| Genre mixes                                                                     | Mixes de gêneros                                                                |
| Noise (the category for sleep noise, where Wave names genre families)           | Ruído                                                                           |
| Mix / Download Mix                                                              | Mix / Baixar mix                                                                |
| A mix's caption naming its artist or genre                                      | Mix de `<x>`                                                                    |
| Mostly familiar, More familiar, Balanced, Mostly new, All new (Discover levels) | Quase só conhecidas, Mais conhecidas, Equilibrado, Mais novidades, Só novidades |
| Recap                                                                           | Retrospectiva                                                                   |
| Stats                                                                           | Estatísticas                                                                    |
| Last 7 days, Last 30 days, Last 12 months, All time                             | Últimos 7 dias, Últimos 30 dias, Últimos 12 meses, Todo o período               |
| Listening History                                                               | Histórico de ouvidas                                                            |
| Go to this moment (a Listening History result's icon)                           | Ir para este momento                                                            |
| Go to (the card of months)                                                      | Ir para                                                                         |
| `<day>`, go to a month (a day's heading for screen readers)                     | `<dia>`, ir para um mês                                                         |
| Remove from History (a play's action for screen readers)                        | Remover do histórico                                                            |
| Play removed / N plays removed (toast)                                          | Reprodução removida / N reproduções removidas                                   |
| Find in Playlist (Find in Songs, Find in Albums…)                               | Buscar na playlist (Buscar em músicas, Buscar em álbuns…)                       |
| Search Settings; No settings match                                              | Buscar nos Ajustes; Nenhum ajuste encontrado                                    |
| Keep Find Field Visible                                                         | Manter campo de busca visível                                                   |
| Favorites (the pill on Albums and Artists)                                      | Favoritas                                                                       |
| No albums with favorite songs, No artists with favorite songs                   | Nenhum álbum com músicas favoritas, Nenhum artista com músicas favoritas        |
| Colour at the Top of Pages                                                      | Cor no topo das páginas                                                         |
| Recognize Song                                                                  | Reconhecer música                                                               |
| What's New, New, Fixes                                                          | Novidades, Novo, Correções                                                      |
| Version                                                                         | Versão                                                                          |
| Version History                                                                 | Histórico de versões                                                            |
| Current (the running version, in Version History)                               | Atual                                                                           |
| Recognized songs (notification channel, Library entry and screen)               | Músicas reconhecidas                                                            |
| Clear history, Clear recognized songs?                                          | Limpar histórico, Limpar músicas reconhecidas?                                  |
| See recognized songs                                                            | Ver músicas reconhecidas                                                        |
| Today, Yesterday (day headings)                                                 | Hoje, Ontem                                                                     |
| Lyrics                                                                          | Letra                                                                           |
| Lyrics online                                                                   | Letras online                                                                   |
| Karaoke                                                                         | Karaokê                                                                         |
| Translate / Translate Lyrics                                                    | Traduzir / Traduzir letra                                                       |
| Lyrics translation                                                              | Tradução da letra                                                               |
| Genius insights, About, Annotations                                             | Informações do Genius, Sobre, Anotações                                         |
| Related (Now Playing's view)                                                    | Relacionadas                                                                    |
| Related · from <song> (the phone's Queue heading after a Search tap or a link)  | Relacionadas · de <música>                                                      |
| from <song> (under Related's title)                                             | de <música>                                                                     |
| Songs, Artists (Related's headings)                                             | Músicas, Artistas                                                               |
| Couldn't load the related songs                                                 | Não foi possível carregar as relacionadas                                       |
| Crossfade                                                                       | Crossfade                                                                       |
| Explicit / Don't play explicit                                                  | Explícito / Não reproduzir conteúdo explícito                                   |
| Buffer                                                                          | Buffer                                                                          |
| Normalize Volume                                                                | Normalizar volume                                                               |
| Continue with Magic Queue                                                       | Continuar com a Fila Mágica                                                     |
| Swipe actions                                                                   | Ações de deslizar                                                               |
| Library \| Online (the computer's toggle)                                       | Biblioteca \| Online                                                            |
| Use mobile data for YT Music                                                    | Usar dados móveis no YT Music                                                   |
| Appears on                                                                      | Aparece em                                                                      |
| Import BlackPlayer Stats                                                        | Importar Estatísticas do BlackPlayer                                            |
| Importing playlists from a link                                                 | Importação de playlists por link                                                |
| Download only on Wi-Fi                                                          | Baixar só no Wi-Fi                                                              |
| Waiting for Wi-Fi                                                               | Aguardando Wi-Fi                                                                |
| Free up space                                                                   | Liberar espaço                                                                  |
| Appearance: System, Light, Dark                                                 | Sistema, Claro, Escuro                                                          |
| Theme, Glass, Blur, Refraction, Tint, Rim                                       | Tema, Vidro, Desfoque, Refração, Tonalidade, Borda                              |
| Look / Your Looks                                                               | Visual / Seus visuais                                                           |
| Community Looks / Publish / Unpublish                                           | Visuais da comunidade / Publicar / Despublicar                                  |
| Popular / New (Community Looks' sort)                                           | Populares / Novos                                                               |
| Motion, Bounce amount, Touch, Long-press delay                                  | Movimento, Elasticidade, Toque, Duração do toque longo                          |
| List, Grid, Large Cards, Sort by                                                | Lista, Grade, Cartões grandes, Ordenar por                                      |
| Name, Artist, Year, Date added, Most songs (Albums' and Artists' Sort by)       | Nome, Artista, Ano, Data de adição, Mais músicas                                |
| Alphabet index / Date index (the spine, to TalkBack)                            | Índice alfabético / Índice por data                                             |
| **Actions**                                                                     |                                                                                 |
| Play                                                                            | Reproduzir                                                                      |
| Shuffle / Shuffle all                                                           | Aleatório / Tudo em aleatório                                                   |
| Repeat                                                                          | Repetir                                                                         |
| Play Next                                                                       | Reproduzir a seguir                                                             |
| Add to Queue                                                                    | Adicionar à fila                                                                |
| Play Downloaded Songs                                                           | Tocar músicas baixadas                                                          |
| Add to Playlist                                                                 | Adicionar à playlist                                                            |
| Save as Playlist                                                                | Salvar como playlist                                                            |
| Favorite / Unfavorite                                                           | Favoritar / Desfavoritar                                                        |
| Remove from Favorites                                                           | Remover das Favoritas                                                           |
| Removed from Favorites / N songs removed from Favorites (toast)                 | Removida das Favoritas / N músicas removidas das Favoritas                      |
| Recent searches cleared (toast)                                                 | Buscas recentes limpas                                                          |
| Remove X from recent searches (a row's ×, TalkBack)                             | Remover X das buscas recentes                                                   |
| Removed from recognized songs, History cleared (toasts)                         | Removida das músicas reconhecidas, Histórico limpo                              |
| Dislike removed (toast)                                                         | Não gostei removido                                                             |
| Couldn't remove from the playlist (Undo of an add)                              | Não foi possível remover da playlist                                            |
| Playlist deleted / N playlists deleted (toast)                                  | Playlist apagada / N playlists apagadas                                         |
| Couldn't restore the playlist / the playlists (Undo of a delete)                | Não foi possível restaurar a playlist / as playlists                            |
| Download                                                                        | Baixar                                                                          |
| Download Playlist, Download Album, Download All                                 | Baixar playlist, Baixar álbum, Baixar tudo                                      |
| Download Missing Songs                                                          | Baixar músicas ausentes                                                         |
| Cancel Download                                                                 | Cancelar download                                                               |
| Remove Downloads                                                                | Remover downloads                                                               |
| Retry, Retry All, Retry Failed                                                  | Tentar novamente, Tentar todas novamente, Tentar falhas novamente               |
| Go to Album                                                                     | Ir para o álbum                                                                 |
| Go to Artist                                                                    | Ir para o artista                                                               |
| Share                                                                           | Compartilhar                                                                    |
| Select                                                                          | Selecionar                                                                      |
| Pin to Top / Unpin / Pinned                                                     | Fixar no topo / Desafixar / Fixada                                              |
| Rename Playlist                                                                 | Renomear playlist                                                               |
| Delete / Delete Playlist                                                        | Apagar / Apagar playlist                                                        |
| Remove / Remove from Playlist / Remove from Library                             | Remover / Remover da playlist / Remover da Biblioteca                           |
| Change Image, Adjust Image, Remove Image                                        | Alterar imagem, Ajustar imagem, Remover imagem                                  |
| Playlist image                                                                  | Imagem da playlist                                                              |
| Fix Song                                                                        | Corrigir música                                                                 |
| Song Details                                                                    | Detalhes da música                                                              |
| Genre (probable), Family, File (Song Details)                                   | Gênero (provável), Família, Arquivo                                             |
| Plays: None, Last played, Released: Add (Song Details)                          | Reproduções: Nenhuma, Última reprodução, Lançamento: Adicionar                  |
| Song stats: In this year's ranking, Most in a day                               | Estatísticas da música: No ranking deste ano, Recorde num dia                   |
| First play, Last play (Song stats)                                              | Primeira vez, Última vez                                                        |
| Plays by month, To the end, When you play it (Song stats)                       | Reproduções por mês, Até o fim, Hora em que mais toca                           |
| Import                                                                          | Importar                                                                        |
| Export to YT Music, Export                                                      | Exportar para o YT Music, Exportar                                              |
| Waiting to export / Exporting <x> of <x>                                        | Aguardando exportação / Exportando <x> de <x>                                   |
| Rescan library                                                                  | Verificar Biblioteca de novo                                                    |
| Edit                                                                            | Editar                                                                          |
| Done                                                                            | OK                                                                              |
| Play (DJ: starts the queue; Play · <x> with <x> tiles selected)                 | Reproduzir                                                                      |
| Cancel                                                                          | Cancelar                                                                        |
| Undo                                                                            | Desfazer                                                                        |
| New releases / New releases and shows (in `<x>`) (follow level icons)           | Novos lançamentos / Novos lançamentos e shows (em `<x>`)                        |
| Show More                                                                       | Mostrar mais                                                                    |
| Clear / Clear All                                                               | Limpar / Limpar tudo                                                            |
| Pause / Resume (downloads)                                                      | Pausar / Retomar                                                                |
| Cancel All (downloads)                                                          | Cancelar tudo                                                                   |
| Cancel <x> downloads? / Keep Downloading                                        | Cancelar <x> downloads? / Continuar baixando                                    |
| N downloads cancelled / N failed downloads cleared (toasts)                     | N downloads cancelados / N falhas removidas                                     |
| Paused · <x> of <x> (download notification, a paused group's line)              | Pausado · <x> de <x>                                                            |
| Paused · <x> songs left (a paused group's header)                               | Pausado · <x> músicas restantes                                                 |
| Pause / Resume / Cancel Downloads (one playlist's or album's)                   | Pausar / Retomar / Cancelar downloads                                           |
| Show all                                                                        | Ver tudo                                                                        |
| Show Songs / Hide Songs                                                         | Mostrar músicas / Ocultar músicas                                               |
| Sign In / Sign Out                                                              | Iniciar sessão / Finalizar sessão                                               |
| Sign Out on All Phones                                                          | Finalizar sessão em todos os celulares                                          |
| Sign In with Google                                                             | Iniciar sessão com o Google                                                     |
| Send to Leo / Save Logs (render-error screen)                                   | Enviar para o Leo / Salvar logs                                                 |
| Send logs to Leo (Version History)                                              | Enviar logs para o Leo                                                          |
| Updates, Show What's New (Version History)                                      | Atualizações, Mostrar novidades                                                 |
| Install Now (Settings' Version History row)                                     | Instalar agora                                                                  |
| Check for updates (the tab card's button)                                       | Procurar atualizações                                                           |
| Update ready (Version History's strip)                                          | Atualização pronta                                                              |
| Tab bar options (the tab card, for screen readers)                              | Opções da barra de abas                                                         |
| See All (the What's New card's link to Version History)                         | Ver tudo                                                                        |
| **States and messages**                                                         |                                                                                 |
| Couldn't `<x>` ("Couldn't load the songs")                                      | Não foi possível `<x>` ("Não foi possível carregar as músicas")                 |
| Try Again                                                                       | Tentar novamente                                                                |
| Updating…                                                                       | Atualizando…                                                                    |
| Loading…                                                                        | Carregando…                                                                     |
| No internet                                                                     | Sem internet                                                                    |
| Slow connection                                                                 | Conexão lenta                                                                   |
| Back online                                                                     | De volta                                                                        |
| Internet's back · tap play                                                      | A internet voltou · toque no play                                               |
| Scanning…                                                                       | Verificando…                                                                    |
| Downloading / Downloaded / Waiting                                              | Baixando / Baixada / Aguardando                                                 |
| Saving                                                                          | Salvando                                                                        |
| Paused                                                                          | Pausado                                                                         |
| Failed / `<x>` songs failed                                                     | Falhou / `<x>` músicas falharam                                                 |
| Not found online                                                                | Não encontrada online                                                           |
| Local file on Spotify                                                           | Arquivo local no Spotify                                                        |
| Offline / No connection                                                         | Offline / Sem conexão                                                           |
| No answer online                                                                | Sem resposta online                                                             |
| No lyrics                                                                       | Sem letra                                                                       |
| No Match                                                                        | Nenhum resultado                                                                |
| No songs match                                                                  | Nenhuma música encontrada                                                       |
| No plays yet                                                                    | Nenhuma reprodução ainda                                                        |
| `<x>` songs (0, 1, 2)                                                           | Nenhuma música, 1 música, 2 músicas                                             |
| Imported                                                                        | Importada                                                                       |
| Unfollowed `<x>`                                                                | Você deixou de seguir `<x>`                                                     |
| `<x>` plays in the last 90 days (1, 2)                                          | 1 reprodução nos últimos 90 dias, 2 reproduções nos últimos 90 dias             |
| Signed Out / Signing In…                                                        | Sessão finalizada / Iniciando sessão…                                           |
| `<x>` of `<y>`                                                                  | `<x>` de `<y>`                                                                  |
| About `<x>` left                                                                | Cerca de `<x>` restantes                                                        |
| Song links (Settings › Accounts)                                                | Links de música                                                                 |
| Open song links in Wave                                                         | Abrir links de música no Wave                                                   |
| Offer copied links                                                              | Oferecer links copiados                                                         |
| Listen, Open (the copied-link toast's actions)                                  | Ouvir, Abrir                                                                    |
| Release page (a smart link: one button per service)                             | Página de lançamento                                                            |
| Open by default (Android's page)                                                | Abrir por padrão                                                                |
