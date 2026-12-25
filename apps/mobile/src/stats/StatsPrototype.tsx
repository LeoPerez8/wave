/**
 * Prototype (canvas only, never merged): the screens of the Stats spec. Songs, artists, covers,
 * genres, decades and the musical age come from the snapshot; the other numbers are samples.
 */
import { artworkUri } from "@wave/client/artworkUri";
import { genreFamilyName, genrePlayShares, RADIUS, type RecapSongGenre } from "@wave/core";
import IconThumbDown from "@tabler/icons-react-native/IconThumbDown";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ScrollView, View } from "react-native";

import { canvasDatabase } from "@/canvas/canvasDatabase";
import { readLibrary } from "@/canvas/libraryRead";
import { Artwork } from "@/catalog/Artwork";
import { EntryRow } from "@/catalog/EntryRow";
import { CELL, grid } from "@/catalog/grid";
import { PlayShuffle } from "@/catalog/PlayShuffle";
import { TitledSection } from "@/catalog/TitledSection";
import { useChromeInset } from "@/chrome/chrome";
import { ScreenHeader } from "@/components/ScreenHeader";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { ArtworkRow } from "@/search/ArtworkRow";
import { useThemeColor } from "@/theme/useThemeColor";

import { GenrePodium } from "./GenrePodium";
import { useRecaps, useTopArtists, useTopGenres, useTopSongs } from "./hooks";
import { PlayedArtistRow } from "./PlayedEntityViews";
import { RecapsRow } from "./RecapEntry";
import type { Ranked, StatsSong } from "./Stats";
import { PeriodTabs, RankedSongs, statsSongsContext } from "./StatsViews";

type Say = (pt: string, en: string) => string;
const useSay = (): Say => {
  const { language } = useLocalisation();
  return (pt, en) => (language === "pt-BR" ? pt : en);
};
const noop = () => undefined;

const shown = ({ item }: Ranked<StatsSong>) =>
  item.source === "library"
    ? {
        title: item.track.title,
        artist: item.track.artist,
        uri: artworkUri(item.track),
      }
    : {
        title: item.song.title,
        artist: item.song.artists.join(", "),
        uri: item.song.artworkUrl ?? undefined,
      };

function SongLine({ song, detail }: { song: Ranked<StatsSong> | undefined; detail: string }) {
  if (song === undefined) return null;
  const s = shown(song);
  return (
    <ArtworkRow
      title={s.title}
      albumArtist={s.artist}
      detail={detail}
      artworkUri={s.uri}
      onPress={noop}
    />
  );
}

/** #rrggbb between two colours, [share] of the way to [b]. */
const mix = (a: string, b: string, share: number): string => {
  const at = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2]
    .map((i) => Math.round(at(a, i) + (at(b, i) - at(a, i)) * share))
    .map((n) => n.toString(16).padStart(2, "0"))
    .join("")}`;
};

const idOf = ({ item }: Ranked<StatsSong>): number | string =>
  item.source === "library" ? item.track.id : item.song.videoId;

const useShades = () => {
  const [accent, background, fill] = useThemeColor(["accent", "background", "fill"]);
  return { accent, fill, shade: (p: number) => mix(accent, background, 1 - p) };
};

function Axis({ labels, spread = false }: { labels: readonly string[]; spread?: boolean }) {
  return (
    <View className="flex-row justify-between" style={{ marginTop: CELL / 2 }}>
      {labels.map((label, i) => (
        <Text
          key={i}
          variant="caption"
          tone="secondary"
          numberOfLines={1}
          style={spread ? { flex: 1, textAlign: "center" } : undefined}
        >
          {label}
        </Text>
      ))}
    </View>
  );
}

function Bars({
  values,
  height = 112,
  strong,
}: {
  values: readonly number[];
  height?: number;
  strong?: number;
}) {
  const { shade } = useShades();
  const top = Math.max(...values);
  return (
    <View className="flex-row items-end border-b border-separator" style={{ height, gap: 2 }}>
      {values.map((value, i) => (
        <View key={i} className="flex-1 items-center">
          <View
            style={{
              width: "100%",
              maxWidth: 24,
              height: Math.max(2, (value / top) * (height - 1)),
              backgroundColor: shade(strong === undefined || strong === i ? 1 : 0.5),
              borderTopLeftRadius: values.length > 20 ? 2 : 4,
              borderTopRightRadius: values.length > 20 ? 2 : 4,
            }}
          />
        </View>
      ))}
    </View>
  );
}

function Facts({ facts }: { facts: readonly (readonly [string, string])[] }) {
  return (
    <View className="flex-row flex-wrap" style={{ rowGap: CELL * 2 }}>
      {facts.map(([value, label]) => (
        <View key={label} style={{ width: "50%", paddingRight: CELL }}>
          <Text variant="title2" weight={500} tabular>
            {value}
          </Text>
          <Text variant="footnote" tone="secondary">
            {label}
          </Text>
        </View>
      ))}
    </View>
  );
}

function Meter({ share }: { share: number }) {
  const { accent, fill } = useShades();
  return (
    <View style={{ height: CELL, borderRadius: 4, backgroundColor: fill }}>
      <View
        style={{ height: CELL, borderRadius: 4, width: `${share * 100}%`, backgroundColor: accent }}
      />
    </View>
  );
}

function Legend({ items }: { items: readonly (readonly [string, string])[] }) {
  return (
    <View className="flex-row flex-wrap" style={{ columnGap: CELL * 2, rowGap: CELL / 2 }}>
      {items.map(([label, colour]) => (
        <View key={label} className="flex-row items-center" style={{ gap: 6 }}>
          <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: colour }} />
          <Text variant="footnote" tone="secondary">
            {label}
          </Text>
        </View>
      ))}
    </View>
  );
}

const MONTHS_PT = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
const noise = (i: number) => (((Math.sin(i * 127.1 + 3) * 43758.5453) % 1) + 1) % 1;

function Page({ title, line, children }: { title: string; line?: string; children: ReactNode }) {
  const bottom = useChromeInset();
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader title={title} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottom }}>
        {line !== undefined && (
          <Text variant="footnote" tone="secondary">
            {line}
          </Text>
        )}
        {children}
      </ScrollView>
    </View>
  );
}

function Main() {
  const { strings } = useLocalisation();
  const say = useSay();
  const recaps = useRecaps();
  const songs = useTopSongs("month");
  const genres = useTopGenres("month");
  return (
    <Page title={strings.home.sections.stats}>
      {recaps !== undefined && recaps.length > 0 && (
        <TitledSection title={strings.stats.recaps} first>
          <RecapsRow recaps={recaps} />
        </TitledSection>
      )}
      <View style={{ height: CELL * 2 }} />
      <PeriodTabs period="month" onChange={noop} />
      <View style={{ height: CELL * 2 }} />
      <Facts
        facts={[
          ["48 h 37 min", strings.stats.facts.timeListened],
          ["812", strings.stats.facts.plays],
        ]}
      />
      <TitledSection title={say("Tempo ouvido", "Time listened")}>
        <View>
          <Bars values={Array.from({ length: 30 }, (_, i) => 30 + noise(i) * 110)} />
          <Axis labels={say("26 nov,10 dez,25 dez", "Nov 26,Dec 10,Dec 25").split(",")} />
        </View>
      </TitledSection>
      {songs !== undefined && songs.length > 0 && (
        <TitledSection
          title={strings.stats.rankings.songs}
          action={{ label: strings.home.seeAll, onPress: noop }}
        >
          <RankedSongs ranking={songs.slice(0, 5)} context={statsSongsContext("month")} />
        </TitledSection>
      )}
      {genres !== undefined && genres.length > 0 && (
        <TitledSection title={strings.stats.genres}>
          <GenrePodium genres={genres} />
        </TitledSection>
      )}
      <View style={{ marginTop: CELL * 5 }}>
        <EntryRow label={say("Músicas", "Songs")} onPress={noop} />
        <EntryRow label={say("Hábitos", "Habits")} onPress={noop} />
        <EntryRow label={say("Descoberta", "Discovery")} onPress={noop} />
        <EntryRow
          label={say("Gosto e biblioteca", "Taste and Library")}
          onPress={noop}
          divider={false}
        />
      </View>
    </Page>
  );
}

function Genre() {
  const { strings } = useLocalisation();
  const say = useSay();
  const songs = useTopSongs("month", 100);
  const genres = useTopGenres("month");
  const family = genres?.[0];
  const [tags, setTags] = useState<readonly RecapSongGenre[]>([]);
  useEffect(() => {
    if (songs === undefined) return;
    void readLibrary((store) => store.songGenres(songs.map(idOf), true)).then(setTags);
  }, [songs]);
  const inFamily = (songs ?? []).filter((entry) =>
    genrePlayShares(
      [{ id: idOf(entry), countedPlays: 1, listenedMs: 0, latestPlayAt: 0, sortKey: "" }],
      tags,
    ).some((share) => share.family.key === family?.family.key),
  );
  return (
    <Page
      title={family === undefined ? "" : genreFamilyName(family.family.name, strings)}
      line={
        family === undefined
          ? ""
          : say(
              `${strings.stats.genrePercent(family.share)} das reproduções dos últimos 30 dias`,
              `${strings.stats.genrePercent(family.share)} of plays in the last 30 days`,
            )
      }
    >
      <View style={{ paddingVertical: CELL * 2 }}>
        <SegmentedControl
          role="tab"
          fill
          label={strings.stats.genres}
          selected="songs"
          onSelect={noop}
          segments={[
            { id: "songs", label: strings.stats.facts.songs },
            { id: "artists", label: strings.stats.facts.artists },
          ]}
        />
      </View>
      {inFamily.length > 0 && (
        <View style={{ gap: CELL }}>
          <PlayShuffle onPlay={noop} onShuffle={noop} />
          <RankedSongs ranking={inFamily.slice(0, 10)} context={statsSongsContext("month")} />
        </View>
      )}
    </Page>
  );
}

function Song() {
  const { strings } = useLocalisation();
  const say = useSay();
  const top = useTopSongs("all")?.[0];
  if (top === undefined) return <Page title="">{null}</Page>;
  const s = shown(top);
  const n = top.countedPlays;
  return (
    <Page title={say("Estatísticas da música", "Song stats")}>
      <View className="flex-row items-center" style={{ gap: CELL * 2, marginTop: CELL * 2 }}>
        <Artwork uri={s.uri} size={88} radius={RADIUS.tile} />
        <View className="flex-1">
          <Text variant="title3" weight={500} verbatim numberOfLines={2}>
            {s.title}
          </Text>
          <Text variant="subheadline" tone="secondary" numberOfLines={1}>
            {s.artist}
          </Text>
        </View>
      </View>
      <View style={{ height: CELL * 4 }} />
      <Facts
        facts={[
          [`${n}×`, strings.stats.facts.plays],
          [`${Math.round((n * 3.6) / 60)} h`, strings.stats.facts.timeListened],
          ["#1", say("No ranking deste ano", "In this year's ranking")],
          ["6×", say("Recorde num dia, 3 nov", "Most in a day, Nov 3")],
          [say("8 mar 2026", "Mar 8, 2026"), say("Primeira vez", "First play")],
          [say("Hoje", "Today"), say("Última vez", "Last play")],
        ]}
      />
      <TitledSection title={say("Reproduções por mês", "Plays by month")}>
        <View>
          <Bars values={[0, 0, 6, 14, 22, 31, 18, 12, 9, 11, 20, 21]} />
          <Axis spread labels={MONTHS_PT} />
        </View>
      </TitledSection>
      <TitledSection title={say("Até o fim", "To the end")}>
        <View style={{ gap: CELL }}>
          <Text variant="body">
            {say("Ouvida inteira em 91% das vezes", "Heard in full 91% of the time")}
          </Text>
          <Meter share={0.91} />
        </View>
      </TitledSection>
      <TitledSection title={say("Hora em que mais toca", "When you play it")}>
        <View>
          <Bars
            height={64}
            values={[2, 1, 0, 0, 0, 1, 6, 14, 18, 9, 6, 5, 8, 7, 6, 8, 9, 14, 19, 16, 11, 8, 5, 3]}
          />
          <Axis labels={["0h", "6h", "12h", "18h", "23h"]} />
        </View>
      </TitledSection>
    </Page>
  );
}

function Songs() {
  const say = useSay();
  const all = useTopSongs("all", 100) ?? [];
  const secondary = useThemeColor("secondary");
  const skipped = (i: number, a: number, b: number) => (
    <View key={i} className="flex-row items-center">
      <View className="flex-1">
        <SongLine
          song={all[i]}
          detail={say(`Pulada ${a} de ${b} vezes`, `Skipped ${a} of ${b} times`)}
        />
      </View>
      <Press
        accessibilityRole="button"
        accessibilityLabel={say("Não gostei", "Dislike")}
        onPress={noop}
        style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}
      >
        <IconThumbDown size={22} color={secondary} strokeWidth={1.75} />
      </Press>
    </View>
  );
  const times = (a: number, b: number) => say(`${a} de ${b} vezes`, `${a} of ${b} times`);
  return (
    <Page title={say("Músicas", "Songs")} line={say("Últimos 12 meses", "Last 12 months")}>
      <TitledSection title={say("Mais puladas", "Most skipped")}>
        <View>
          {skipped(60, 9, 11)}
          {skipped(64, 12, 17)}
          {skipped(71, 7, 12)}
        </View>
      </TitledSection>
      <TitledSection title={say("Ouvidas até o fim", "Heard to the end")}>
        <View>
          <SongLine song={all[1]} detail={times(31, 31)} />
          <SongLine song={all[4]} detail={times(58, 60)} />
          <SongLine song={all[7]} detail={times(38, 40)} />
        </View>
      </TitledSection>
      <TitledSection title={say("No repeat", "On repeat")}>
        <View>
          <SongLine song={all[0]} detail={say("14× em 3 de novembro", "14× on November 3")} />
          <SongLine song={all[9]} detail={say("11× em 19 de agosto", "11× on August 19")} />
        </View>
      </TitledSection>
      <TitledSection title={say("Paixões que passaram", "Old flames")}>
        <View>
          <SongLine song={all[23]} detail={say("74× em abril e maio", "74× in April and May")} />
          <SongLine song={all[31]} detail={say("46× em fevereiro", "46× in February")} />
        </View>
      </TitledSection>
      <TitledSection title={say("Clássicos pessoais", "Personal classics")}>
        <View>
          <SongLine
            song={all[2]}
            detail={say("Tocou em 12 meses diferentes", "Played in 12 different months")}
          />
          <SongLine
            song={all[5]}
            detail={say("Tocou em 11 meses diferentes", "Played in 11 different months")}
          />
        </View>
      </TitledSection>
    </Page>
  );
}

function Heat() {
  const say = useSay();
  const { shade } = useShades();
  const days = say("seg,ter,qua,qui,sex,sáb,dom", "Mon,Tue,Wed,Thu,Fri,Sat,Sun").split(",");
  const week = [3, 0, 0, 16, 60, 28, 24, 22, 40, 82, 52, 18];
  const rest = [8, 4, 0, 0, 4, 20, 38, 42, 48, 46, 40, 24];
  return (
    <View style={{ gap: 2 }}>
      <View className="flex-row" style={{ paddingLeft: 36 }}>
        {["0h", "6h", "12h", "18h"].map((h) => (
          <Text key={h} variant="caption" tone="secondary" className="flex-1">
            {h}
          </Text>
        ))}
      </View>
      {days.map((day, r) => (
        <View key={day} className="flex-row items-center" style={{ gap: 2 }}>
          <Text variant="caption" tone="secondary" numberOfLines={1} style={{ width: 34 }}>
            {day}
          </Text>
          {(r > 4 ? rest : week).map((base, c) => {
            const value = r === 4 && c === 9 ? 100 : base * (0.75 + noise(r * 12 + c) * 0.45);
            return (
              <View
                key={c}
                className="flex-1"
                style={{
                  height: 20,
                  borderRadius: 3,
                  backgroundColor: shade(0.08 + (Math.min(100, value) / 100) * 0.92),
                }}
              />
            );
          })}
        </View>
      ))}
    </View>
  );
}

function Year({ from }: { from: number }) {
  const { language } = useLocalisation();
  const { shade } = useShades();
  const first = new Date(2026, from, 1);
  const lead = (first.getDay() + 6) % 7;
  const count = Math.round((new Date(2026, from + 6, 1).getTime() - first.getTime()) / 864e5);
  const weeks = Array.from({ length: 27 }, (_, w) =>
    Array.from({ length: 7 }, (__, d) => w * 7 + d - lead),
  );
  const name = new Intl.DateTimeFormat(language, { month: "short" });
  return (
    <View>
      <Axis
        spread
        labels={Array.from({ length: 6 }, (_, m) =>
          name.format(new Date(2026, from + m, 1)).replace(".", ""),
        )}
      />
      <View className="flex-row" style={{ gap: 2, marginTop: CELL / 2 }}>
        {weeks.map((week, w) => (
          <View key={w} className="flex-1" style={{ gap: 2 }}>
            {week.map((day) => {
              const real =
                day >= 0 && day < count && new Date(2026, from, day + 1) <= new Date(2026, 11, 25);
              const v = noise(from * 31 + day);
              return (
                <View
                  key={day}
                  style={{
                    aspectRatio: 1,
                    borderRadius: 2,
                    backgroundColor: real ? shade(v < 0.1 ? 0.08 : 0.15 + v * v * 0.85) : undefined,
                  }}
                />
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
}

function Habits() {
  const say = useSay();
  const artist = useTopArtists("all")?.[0]?.item.name ?? "";
  const all = useTopSongs("all", 100) ?? [];
  return (
    <Page title={say("Hábitos", "Habits")} line="2026">
      <TitledSection title={say("Mapa de horas", "Hours")}>
        <View style={{ gap: CELL * 1.5 }}>
          <Text variant="body">
            {say("Sexta às 18h é a sua hora.", "Friday at 6 PM is your time.")}
          </Text>
          <Heat />
        </View>
      </TitledSection>
      <TitledSection title={say("Seu ano, dia a dia", "Your year, day by day")}>
        <View style={{ gap: CELL }}>
          <Year from={0} />
          <Year from={6} />
        </View>
      </TitledSection>
      <TitledSection title={say("Sequência", "Streak")}>
        <Facts
          facts={[
            [say("36 dias", "36 days"), say("Seguidos, até hoje", "In a row, until today")],
            [say("61 dias", "61 days"), say("Recorde", "Longest")],
          ]}
        />
      </TitledSection>
      <TitledSection title={say("Recordes", "Records")}>
        <View style={{ gap: CELL * 2 }}>
          {(
            [
              [
                "5 h 48 min",
                say("Dia com mais música", "Most music in a day"),
                say("15 ago", "Aug 15"),
              ],
              ["3 h 12 min", say("Sessão mais longa", "Longest session"), say("22 out", "Oct 22")],
              ["27×", say(`${artist} num só dia`, `${artist} in a day`), say("3 nov", "Nov 3")],
            ] as const
          ).map(([value, label, day]) => (
            <View key={label} className="flex-row items-center" style={{ gap: CELL }}>
              <View className="flex-1">
                <Text variant="title2" weight={500} tabular>
                  {value}
                </Text>
                <Text variant="footnote" tone="secondary">
                  {label}
                </Text>
              </View>
              <Text variant="footnote" tone="secondary">
                {day}
              </Text>
            </View>
          ))}
        </View>
      </TitledSection>
      <TitledSection title={say("Cada parte do dia", "Parts of the day")}>
        <View style={{ gap: CELL * 2 }}>
          <SegmentedControl
            role="tab"
            fill
            label={say("Cada parte do dia", "Parts of the day")}
            selected="0"
            onSelect={noop}
            segments={say("Manhã,Tarde,Noite,Madrugada", "Morning,Afternoon,Evening,Night")
              .split(",")
              .map((label, i) => ({ id: String(i), label }))}
          />
          <RankedSongs
            ranking={all
              .slice(3, 8)
              .map((song, i) => ({ ...song, countedPlays: [24, 19, 15, 12, 9][i]! }))}
            context={statsSongsContext("all")}
          />
        </View>
      </TitledSection>
    </Page>
  );
}

/** A song of [artist] in the snapshot, standing in for the one that led to them. */
const songBy = (artist: string): string =>
  String(
    canvasDatabase().row(
      `SELECT t.title AS title FROM tracks t JOIN artists a ON a.id = t.artist_id
       WHERE a.name = ? AND length(t.title) < 16 ORDER BY t.id LIMIT 1`,
      [artist],
    )?.title ?? "",
  );

function Discovery() {
  const say = useSay();
  const { shade } = useShades();
  const artists = useTopArtists("all", 40) ?? [];
  const sources: readonly (readonly [string, number, number])[] = [
    ["Magic Queue", 38, 23],
    [say("Lista de músicas", "Songs list"), 27, 44],
    ["Playlists", 14, 46],
    [say("Páginas de artista", "Artist pages"), 12, 75],
    [say("Álbuns", "Albums"), 5, 67],
  ];
  return (
    <Page title={say("Descoberta", "Discovery")} line={say("Últimos 30 dias", "Last 30 days")}>
      <TitledSection title={say("Novas e conhecidas", "New and known")}>
        <View style={{ gap: CELL * 1.5 }}>
          <Text variant="body">
            {say("68 músicas que você nunca tinha ouvido.", "68 songs you had never heard before.")}
          </Text>
          <View className="flex-row" style={{ gap: 2, height: 28 }}>
            <View style={{ flex: 28, borderRadius: 4, backgroundColor: shade(1) }} />
            <View style={{ flex: 72, borderRadius: 4, backgroundColor: shade(0.4) }} />
          </View>
          <Legend
            items={[
              [say("Novas, 28%", "New, 28%"), shade(1)],
              [say("Conhecidas, 72%", "Known, 72%"), shade(0.4)],
            ]}
          />
        </View>
      </TitledSection>
      <TitledSection title={say("Artistas descobertos", "Artists discovered")}>
        <View>
          {artists.slice(22, 26).map(({ item }, i) => (
            <PlayedArtistRow
              key={item.id}
              artist={item}
              index={i}
              detail={
                i < 3
                  ? say(
                      `${[42, 17, 9][i]}×, entrou por ${songBy(item.name)}`,
                      `${[42, 17, 9][i]}×, came in with ${songBy(item.name)}`,
                    )
                  : say("3×, parou por aí", "3×, then stopped")
              }
            />
          ))}
        </View>
      </TitledSection>
      <TitledSection title={say("De onde vêm suas músicas", "Where your music comes from")}>
        <View style={{ gap: CELL * 2 }}>
          {sources.map(([name, share, skips]) => (
            <View key={name} style={{ gap: 6 }}>
              <View className="flex-row justify-between" style={{ gap: CELL }}>
                <Text variant="body" className="flex-1">
                  {name} {share}%
                </Text>
                <Text variant="footnote" tone="secondary" tabular>
                  {say(`${skips}% puladas`, `${skips}% skipped`)}
                </Text>
              </View>
              <Meter share={share / 38} />
            </View>
          ))}
        </View>
      </TitledSection>
    </Page>
  );
}

const DECADES = [1960, 1970, 1980, 1990, 2000, 2010, 2020];
/** Counted plays by release year, and the age: recent years weigh less, up to 18 years back. */
const releaseYears = () => {
  const row = canvasDatabase().row(
    `SELECT json_group_array(json_array(y, n)) AS years FROM (
      SELECT CAST(coalesce(substr(t.release_date, 1, 4), t.year) AS integer) AS y, count(*) AS n
      FROM play_events e JOIN tracks t ON t.id = e.track_id
      WHERE e.counted AND NOT e.removed GROUP BY 1 HAVING y >= 1960)`,
  );
  const years = new Map(JSON.parse(String(row?.years ?? "[]")) as [number, number][]);
  const total = [...years.values()].reduce((a, b) => a + b, 0);
  const weigh = (y: number) => (years.get(y) ?? 0) * Math.min(1, (2028 - y) / 20);
  let best = { from: 2000, plays: 0 };
  for (let from = 1960; from <= 2022; from++) {
    const plays = [0, 1, 2, 3, 4].reduce((sum, i) => sum + weigh(from + i), 0);
    if (plays > best.plays) best = { from, plays };
  }
  return {
    age: 2026 - (best.from + 2) + 18,
    shares: DECADES.map(
      (d) =>
        [...years].reduce((sum, [y, n]) => sum + (Math.floor(y / 10) * 10 === d ? n : 0), 0) /
        Math.max(1, total),
    ),
  };
};

function Taste() {
  const { strings } = useLocalisation();
  const say = useSay();
  const { accent, shade } = useShades();
  const genres = useTopGenres("all") ?? [];
  const all = useTopSongs("all", 100) ?? [];
  const { age, shares } = useMemo(() => releaseYears(), []);
  const strong = shares.indexOf(Math.max(...shares));
  const colours = [accent, shade(0.62), shade(0.38), shade(0.18)];
  const names = genres.slice(0, 3).map((g) => genreFamilyName(g.family.name, strings));
  return (
    <Page
      title={say("Gosto e biblioteca", "Taste and Library")}
      line={say("Todo o período", "All time")}
    >
      <TitledSection title={say("Sua idade musical", "Your musical age")}>
        <View className="flex-row items-end" style={{ gap: CELL * 1.5 }}>
          <Text variant="index" tabular>
            {age}
          </Text>
          <Text variant="title3" style={{ paddingBottom: CELL }}>
            {say("anos", "years old")}
          </Text>
        </View>
      </TitledSection>
      <TitledSection title={say("Décadas", "Decades")}>
        <View style={{ gap: CELL * 1.5 }}>
          <Text variant="body">
            {say(
              `${Math.round(shares[strong]! * 100)}% do que você ouve é da década de ${DECADES[strong]}.`,
              `${Math.round(shares[strong]! * 100)}% of what you hear is from the ${DECADES[strong]}s.`,
            )}
          </Text>
          <View>
            <Bars values={shares} strong={strong} />
            <Axis spread labels={DECADES.map((d) => String(d % 100).padStart(2, "0"))} />
          </View>
        </View>
      </TitledSection>
      <TitledSection title={say("Gêneros em 12 meses", "Genres in 12 months")}>
        <View style={{ gap: CELL * 1.5 }}>
          <View>
            <View className="flex-row" style={{ height: 150, gap: 2 }}>
              {MONTHS_PT.map((_, i) => {
                const parts = [44 - i * 0.9, 18 + i * 0.4, 7 + i * 0.75];
                const rest = 100 - parts.reduce((a, b) => a + b, 0);
                return (
                  <View key={i} className="flex-1 flex-col-reverse" style={{ gap: 2 }}>
                    {[...parts, rest].map((part, j) => (
                      <View
                        key={j}
                        style={{ flex: part, borderRadius: 2, backgroundColor: colours[j] }}
                      />
                    ))}
                  </View>
                );
              })}
            </View>
            <Axis spread labels={MONTHS_PT} />
          </View>
          <Legend
            items={[...names, say("Outros", "Other")].map((n, i) => [n, colours[i]!] as const)}
          />
        </View>
      </TitledSection>
      <TitledSection title={say("Biblioteca ouvida", "Library heard")}>
        <View style={{ gap: CELL }}>
          <Text variant="body">
            {say("Você ouviu 1.240 de 2.563 músicas.", "You have heard 1,240 of 2,563 songs.")}
          </Text>
          <Meter share={1240 / 2563} />
          <EntryRow
            label={say("Nunca tocadas", "Never played")}
            count={1323}
            divider={false}
            onPress={noop}
          />
        </View>
      </TitledSection>
      <Devices all={all} />
    </Page>
  );
}

function Devices({ all }: { all: readonly Ranked<StatsSong>[] }) {
  const say = useSay();
  const [device, setDevice] = useState("0");
  return (
    <TitledSection title={say("Celular, carro e computador", "Phone, car and computer")}>
      <View style={{ gap: CELL * 1.5 }}>
        <SegmentedControl
          role="tab"
          fill
          label={say("Aparelho", "Device")}
          selected={device}
          onSelect={setDevice}
          segments={say("Celular,Carro,Computador", "Phone,Car,Computer")
            .split(",")
            .map((label, i) => ({ id: String(i), label }))}
        />
        <Text variant="body">{say("71% do tempo, 325 h", "71% of the time, 325 h")}</Text>
        <RankedSongs ranking={all.slice(0, 3)} context={statsSongsContext("all")} />
      </View>
    </TitledSection>
  );
}

const PAGES = {
  main: Main,
  genre: Genre,
  song: Song,
  songs: Songs,
  habits: Habits,
  discovery: Discovery,
  taste: Taste,
} as const;

export function StatsPrototype({ page }: { page: string }) {
  const Shown = PAGES[page as keyof typeof PAGES] ?? Main;
  return <Shown />;
}
