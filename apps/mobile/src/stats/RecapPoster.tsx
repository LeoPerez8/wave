import { useContext } from "react";
import { Image, PixelRatio, View } from "react-native";

import { PlainText } from "@/components/Text";
import {
  formatNumber,
  ytSongArtist,
  genreFamilyName,
  recapTitle,
  recapSongTitle,
  recapPosterField,
  RECAP_FIELD_GROUND,
  RADIUS,
} from "@wave/core";
import { artworkUri } from "@wave/client/artworkUri";
import { useArtistPhoto } from "@/library/artistPhotos";
import { ArtistImage } from "@/catalog/ArtistImage";
import { Artwork } from "@/catalog/Artwork";
import { WaveMark } from "@/components/WaveMark";
import { useLocalisation } from "@/localisation/localisation";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { artistCoverCandidates } from "./artistCoverCandidates";
import { useSongArtwork, type CoverIdentity } from "@/catalog/songArtwork";
import { ImageCaptureContext, useCapturedImage, type ImageCapture } from "@/share/imageCapture";
import type { LoadedRecap } from "./Stats";
import { useRecapFieldImage, useRecapTint } from "./recapFields";

function posterContent(recap: LoadedRecap) {
  const summary = recap.slides.find((s) => s.kind === "summary");
  const artist = recap.slides.find((s) => s.kind === "topArtists")?.artists[0];
  const album = recap.slides.find((s) => s.kind === "topAlbum")?.album;
  const discoveries = recap.slides.find((s) => s.kind === "discovered");
  const habits = recap.slides.find((s) => s.kind === "habits");
  const songs =
    summary?.songs.map(({ item }) =>
      item.source === "library"
        ? {
            id: item.track.id,
            identity: item.track,
            title: item.track.title,
            credits: [item.track.artist],
            cover: artworkUri(item.track, "original"),
          }
        : {
            id: item.song.videoId,
            identity: {
              videoId: item.song.videoId,
              title: item.song.title,
              artist: ytSongArtist(item.song),
              album: item.song.album,
            },
            title: item.song.title,
            credits: item.song.artists,
            cover: item.song.artworkUrl ?? undefined,
          },
    ) ?? [];
  const albumCover =
    album === undefined
      ? undefined
      : "online" in album.item
        ? (album.item.artworkUrl ?? undefined)
        : artworkUri(album.item, "original");
  const artists = summary?.artists.map(({ item }) => ({ id: item.id, title: item.name })) ?? [];
  const albumIdentity = album && {
    title: album.item.title,
    album: album.item.title,
    artist: album.item.albumArtist,
    isAlbum: true,
  };
  return { summary, artist, album, discoveries, habits, songs, albumCover, albumIdentity, artists };
}

/** Fixed artboard geometry shared by all poster designs. */
function posterLayout(
  scale: number,
  ink: string,
  number: (value: number) => string,
  lead: ImageCapture["lead"],
) {
  const box = (x: number, y: number, w: number, h: number) => ({
    position: "absolute" as const,
    left: x * scale,
    top: y * scale,
    width: w * scale,
    height: h * scale,
  });
  const line = (
    value: string,
    x: number,
    y: number,
    w: number,
    size: number,
    lines = 1,
    secondary = false,
    right = false,
    spoken?: string,
  ) => (
    <PlainText
      accessibilityLabel={spoken}
      allowFontScaling={false}
      adjustsFontSizeToFit
      minimumFontScale={0.76}
      numberOfLines={lines}
      className={
        secondary ? "font-sans font-medium text-on-recap" : "font-sans font-bold text-on-recap"
      }
      style={{
        ...box(x, y, w, size * 1.25 * lines + 2),
        color: ink,
        fontSize: size * scale,
        lineHeight: size * 1.22 * scale,
        letterSpacing: -size * 0.025 * scale,
        includeFontPadding: false,
        opacity: secondary ? 0.86 : 1,
        textAlign: right ? "right" : "left",
      }}
    >
      {value}
    </PlainText>
  );
  const stat = (label: string, value: string, x: number) => (
    <View style={box(x, 477, 150, 88)}>
      {line(label, 0, 0, 150, 12.5, 1, true)}
      {line(value, 0, 19, 150, value.length > 9 ? 21 : 32, value.length > 9 ? 2 : 1)}
    </View>
  );
  const ranks = (
    heading: string,
    names: readonly { id: string | number; title: string }[],
    x: number,
    w: number,
    compact = false,
  ) =>
    names.length > 0 && (
      <View style={box(x, 311, w, 157)}>
        {line(heading, 0, 0, w, 12.5, 1, true)}
        {names.map(({ id, title: name }, i) => {
          const label = compact ? recapSongTitle(name) : name;
          // Web ignores adjustsFontSizeToFit. Reserve extra width for uppercase letters.
          const units = label.length * 0.55 + (label.match(/[A-Z]/g)?.length ?? 0) * 0.15;
          const size = Math.min(15, Math.max(11.5, (w - 17) / Math.max(1, units)));
          return (
            <View key={id} style={box(0, 25 + 24 * i, w, 24)}>
              {line(number(i + 1), 0, 1, 14, 13, 1, true)}
              {line(label, 16, (15 - size) / 2, w - 16, size, 1, false, false, name)}
            </View>
          );
        })}
      </View>
    );
  const cover = (
    uri: string | undefined,
    size: number,
    x: number,
    y: number,
    angle = 0,
    identity?: CoverIdentity,
  ) => (
    <View
      style={{
        ...box(x - size / 2, y - size / 2, size, size),
        transform: [{ rotate: `${angle}deg` as const }],
      }}
    >
      <Artwork
        identity={identity}
        {...(identity && lead)}
        uri={uri}
        size={size * scale}
        radius={RADIUS.none}
      />
    </View>
  );
  return { box, line, stat, ranks, cover };
}

/** A missing result leaves its position open for the next credited record. */
function ArtistCovers({
  choices,
  portrait,
  layout,
  scale,
  first,
}: {
  choices: ReturnType<typeof artistCoverCandidates>;
  portrait: string | undefined;
  layout: ReturnType<typeof posterLayout>;
  scale: number;
  first?: string | undefined;
}) {
  const [choice, ...rest] = choices;
  const size = 124;
  const uri = useSongArtwork(
    choice?.cover,
    choice?.identity,
    PixelRatio.getPixelSizeForLayoutSize(size * scale),
  );
  const show = uri && uri !== portrait && uri !== first;
  return (
    <>
      {show &&
        (first ? layout.cover(uri, size, 276, 170, 9) : layout.cover(uri, size, 84, 170, -9))}
      {rest.length > 0 && !(show && first) && (
        <ArtistCovers
          choices={rest}
          portrait={portrait}
          layout={layout}
          scale={scale}
          first={show ? uri : first}
        />
      )}
    </>
  );
}

function ArtistPoster({
  artist,
  content,
  layout,
  scale,
  yt,
}: {
  artist: NonNullable<ReturnType<typeof posterContent>["artist"]>;
  content: ReturnType<typeof posterContent>;
  layout: ReturnType<typeof posterLayout>;
  scale: number;
  yt: boolean;
}) {
  const { strings, language } = useLocalisation();
  const copy = strings.recap;
  const number = (value: number) => formatNumber(language, value);
  const { box, line, stat } = layout;
  const { songs, albumIdentity, albumCover, discoveries } = content;
  const photo = useArtistPhoto(artist.item.name);
  const portrait =
    photo === null ? artworkUri(artist.item.artworkPath ?? undefined, "original") : undefined;
  const choices = artistCoverCandidates(
    artist.item.name,
    songs,
    albumIdentity,
    albumCover,
    portrait,
  );
  return (
    <>
      <ArtistCovers choices={choices} portrait={portrait} layout={layout} scale={scale} />
      <View style={{ ...box(68, 37, 224, 224), borderRadius: 112 * scale, overflow: "hidden" }}>
        <ArtistImage
          artist={"online" in artist.item ? { ...artist.item, placeholder: !yt } : artist.item}
          size={224 * scale}
          large
          shareScale
          square
        />
      </View>
      {line(copy.posterArtist, 23, 278, 314, 13, 1, true)}
      {line(
        artist.item.name,
        21,
        298,
        318,
        artist.item.name.length > 13 ? 32 : 53,
        artist.item.name.length > 13 ? 2 : 1,
      )}
      {line(copy.posterTime(Math.floor(artist.listenedMs / 60000)), 23, 383, 314, 16, 2, true)}
      {stat(copy.posterPlays, number(artist.countedPlays), 23)}
      {stat(copy.posterDiscoveries, number(discoveries?.count ?? 0), 184)}
      {discoveries &&
        line(
          discoveries.artists
            .slice(0, 3)
            .map(({ item }) => item.name)
            .join(" · "),
          23,
          545,
          314,
          13,
          1,
          true,
        )}
    </>
  );
}

function SummaryPoster({
  content,
  layout,
}: {
  content: ReturnType<typeof posterContent>;
  layout: ReturnType<typeof posterLayout>;
}) {
  const { strings, language } = useLocalisation();
  const copy = strings.recap;
  const { songs, artists, summary, albumCover } = content;
  const { cover, ranks, stat, line } = layout;
  const streak = content.habits?.longestStreakDays;
  return (
    <>
      {songs[2] && cover(songs[2].cover, 132, 266, 110, 12)}
      {songs[1] && cover(songs[1].cover, 132, 94, 110, -12)}
      {cover(
        songs[0]?.cover ?? albumCover,
        162,
        180,
        111,
        0,
        songs[0]?.identity ?? content.albumIdentity,
      )}
      {line(formatNumber(language, summary?.minutes ?? 0), 20, 198, 316, 66)}
      {line(copy.minutesListened, 24, 275, 310, 13, 1, true)}
      {ranks(copy.summaryTopArtists, artists, 23, songs.length ? 150 : 314)}
      {ranks(
        copy.summaryTopSongs,
        songs,
        artists.length ? 184 : 23,
        artists.length ? 153 : 314,
        true,
      )}
      {streak !== undefined &&
        stat(
          copy.longestStreak,
          [formatNumber(language, streak), copy.streakDays(streak)].join(" "),
          23,
        )}
      {summary?.genre && stat(copy.topGenre, genreFamilyName(summary.genre.name, strings), 184)}
    </>
  );
}

/** The preview and the shared print share a single 360 x 640 artboard. */
export function RecapPoster({
  recap,
  index,
  width,
}: {
  recap: LoadedRecap;
  index: number;
  width: number;
}) {
  const { strings, language } = useLocalisation();
  const copy = strings.recap;
  const yt = useYtMusicEnabled();
  const scale = width / 360;
  const tint = useRecapTint(recapPosterField(index));
  const { ink } = tint;
  const image = useRecapFieldImage(tint);
  const field = image.state === "drawn" ? image.uri : undefined;
  // Registers the field by its hue while it's drawing or drawn, so a capture waits for it to
  // load; a field that failed to draw lets the capture go on its dark ground.
  const loaded = useCapturedImage(
    image.state === "failed" ? null : `recap:${tint.field}:${tint.rotation}`,
  );
  const content = posterContent(recap);
  const { artist, album, habits, albumCover } = content;
  const number = (value: number) => formatNumber(language, value);
  const layout = posterLayout(scale, ink, number, useContext(ImageCaptureContext)?.lead);
  const { box, line, stat, cover } = layout;
  return (
    <View
      style={{
        width,
        height: 640 * scale,
        overflow: "hidden",
        backgroundColor: RECAP_FIELD_GROUND,
      }}
    >
      {field !== undefined && (
        <Image
          source={{ uri: field }}
          style={box(0, 0, 360, 640)}
          resizeMode="stretch"
          onLoadEnd={loaded}
          accessible={false}
        />
      )}
      {index === 1 && artist ? (
        <ArtistPoster artist={artist} content={content} layout={layout} scale={scale} yt={yt} />
      ) : index === 2 && album ? (
        <>
          {cover(albumCover, 248, 180, 154, -5, content.albumIdentity)}
          {line(copy.topAlbum, 23, 308, 314, 13, 1, true)}
          {line(album.item.title, 22, 329, 316, 34, 2)}
          {line(album.item.albumArtist, 23, 413, 314, 17, 2, true)}
          {stat(copy.posterPlays, number(album.countedPlays), 23)}
          {habits && stat(copy.posterHour, copy.hour(habits.peakHour), 184)}
          {habits &&
            line(
              [copy.listenedMost, copy.onWeekday(habits.peakWeekday)].join(" "),
              23,
              545,
              314,
              13,
              1,
              true,
            )}
        </>
      ) : (
        <SummaryPoster content={content} layout={layout} />
      )}
      <View style={box(23, 585, 28, 28)}>
        <WaveMark size={28 * scale} colour={ink} />
      </View>
      {line(strings.home.title, 58, 588, 66, 18)}
      {line(recapTitle(recap.period, strings), 125, 588, 211, 18, 1, false, true)}
    </View>
  );
}
