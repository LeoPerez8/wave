import { memo, useContext } from "react";
import { Image, PixelRatio, View } from "react-native";

import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from "react-native-svg";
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
    <View style={box(x, 531, 150, 92)}>
      {line(label, 0, 0, 150, 13, 1, true)}
      {line(value, 0, 19, 150, value.length > 9 ? 20 : 35, value.length > 9 ? 2 : 1)}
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
      <View style={box(x, 332, w, 175)}>
        {line(heading, 0, 0, w, 12.5, 1, true)}
        {names.map(({ id, title: name }, i) => {
          const label = compact ? recapSongTitle(name) : name;
          // Web ignores adjustsFontSizeToFit. Reserve extra width for uppercase letters.
          const units = label.length * 0.55 + (label.match(/[A-Z]/g)?.length ?? 0) * 0.15;
          const size = Math.min(15, Math.max(11.5, (w - 17) / Math.max(1, units)));
          return (
            <View key={id} style={box(0, 30 + 26 * i, w, 24)}>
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

/** One vector surface for the grooves, with artwork in the centre label. */
function RecordArt({ size, colour }: { size: number; colour: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 320 320">
      <Defs>
        <LinearGradient id="vinyl" x1="0%" y1="10%" x2="100%" y2="90%">
          <Stop offset="0" stopColor="#080809" />
          <Stop offset="0.3" stopColor="#353539" />
          <Stop offset="0.48" stopColor="#09090a" />
          <Stop offset="0.7" stopColor="#222224" />
          <Stop offset="1" stopColor="#080809" />
        </LinearGradient>
      </Defs>
      <Circle cx={160} cy={160} r={160} fill="url(#vinyl)" />
      {Array.from({ length: 22 }, (_, i) => (
        <Circle
          key={i}
          cx={160}
          cy={160}
          r={66 + i * 4.25}
          fill="none"
          stroke={colour}
          strokeWidth={i % 5 === 0 ? 1 : 0.5}
          opacity={i % 5 === 0 ? 0.32 : 0.16}
        />
      ))}
      <Circle cx={160} cy={160} r={62} fill={colour} />
      <Circle cx={160} cy={160} r={6} fill={RECAP_FIELD_GROUND} />
    </Svg>
  );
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
  const size = 40;
  const uri = useSongArtwork(
    choice?.cover,
    choice?.identity,
    PixelRatio.getPixelSizeForLayoutSize(size * scale),
  );
  const show = uri && uri !== portrait && uri !== first;
  return (
    <>
      {show &&
        (first ? layout.cover(uri, size, 309, 410, 6) : layout.cover(uri, size, 274, 410, -6))}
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
  const { box, line } = layout;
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
      <View style={box(-22, -45, 404, 404)}>
        <ArtistImage
          artist={"online" in artist.item ? { ...artist.item, placeholder: !yt } : artist.item}
          size={404 * scale}
          large
          shareScale
          square
        />
      </View>
      <View style={box(0, 0, 360, 360)}>
        <Svg width={360 * scale} height={360 * scale}>
          <Defs>
            <LinearGradient id="portrait" x1="0%" y1="0%" x2="0%" y2="100%">
              <Stop offset="0" stopColor={RECAP_FIELD_GROUND} stopOpacity={0.8} />
              <Stop offset="0.28" stopColor={RECAP_FIELD_GROUND} stopOpacity={0} />
              <Stop offset="0.5" stopColor={RECAP_FIELD_GROUND} stopOpacity={0} />
              <Stop offset="1" stopColor={RECAP_FIELD_GROUND} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#portrait)" />
        </Svg>
      </View>
      {line(copy.posterArtist, 21, 275, 318, 14, 1, true)}
      {line(artist.item.name, 18, 294, 324, artist.item.name.length > 11 ? 34 : 54, 2)}
      <ArtistCovers choices={choices} portrait={portrait} layout={layout} scale={scale} />
      {line(copy.posterTime(Math.floor(artist.listenedMs / 60000)), 21, 394, 222, 16, 2, true)}
      {line(number(artist.countedPlays), 18, 456, 154, 43)}
      {line(copy.posterPlays, 21, 510, 154, 14, 1, true)}
      {line(number(discoveries?.count ?? 0), 185, 456, 152, 43)}
      {line(copy.posterDiscoveries, 188, 510, 150, 14, 1, true)}
      {discoveries &&
        line(
          discoveries.artists
            .slice(0, 3)
            .map(({ item }) => item.name)
            .join(" · "),
          21,
          561,
          318,
          17,
          2,
        )}
    </>
  );
}

function SummaryPoster({
  content,
  layout,
  scale,
  ink,
}: {
  content: ReturnType<typeof posterContent>;
  layout: ReturnType<typeof posterLayout>;
  scale: number;
  ink: string;
}) {
  const { strings, language } = useLocalisation();
  const copy = strings.recap;
  const { songs, artists, summary, albumCover } = content;
  const { cover, ranks, stat, line, box } = layout;
  const streak = content.habits?.longestStreakDays;
  const total = formatNumber(language, summary?.minutes ?? 0);
  return (
    <>
      <View style={box(216, 74, 228, 228)}>
        <RecordArt size={228 * scale} colour={ink} />
      </View>
      <View style={{ ...box(288, 146, 84, 84), borderRadius: 42 * scale, overflow: "hidden" }}>
        {cover(
          songs[0]?.cover ?? albumCover,
          84,
          42,
          42,
          0,
          songs[0]?.identity ?? content.albumIdentity,
        )}
      </View>
      {line(copy.minutesListened, 22, 137, 212, 16, 1, true)}
      {line(total, 17, 156, 192, Math.min(62, 336 / total.length))}
      <View
        style={{ ...box(22, 516, 316, 1), backgroundColor: RECAP_FIELD_GROUND, opacity: 0.45 }}
      />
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

function AlbumField() {
  const tint = useRecapTint(recapPosterField(2));
  const image = useRecapFieldImage(tint);
  const field = image.state === "drawn" ? image.uri : undefined;
  // Registers the field by its hue while it's drawing or drawn, so a capture waits for it to
  // load; a field that failed to draw lets the capture go on its dark ground.
  const loaded = useCapturedImage(
    image.state === "failed" ? null : `recap:${tint.field}:${tint.rotation}`,
  );
  return field === undefined ? null : (
    <Image
      source={{ uri: field }}
      style={{ position: "absolute", width: "100%", height: "100%" }}
      resizeMode="stretch"
      onLoadEnd={loaded}
      accessible={false}
    />
  );
}

/** The preview and the shared print share a single 360 x 640 artboard. */
export const RecapPoster = memo(function RecapPoster({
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
  const content = posterContent(recap);
  const { artist, album, habits, albumCover } = content;
  const number = (value: number) => formatNumber(language, value);
  const print = index === 0 ? RECAP_FIELD_GROUND : ink;
  const layout = posterLayout(scale, print, number, useContext(ImageCaptureContext)?.lead);
  const { box, line, stat, cover } = layout;
  return (
    <View
      style={{
        width,
        height: 640 * scale,
        overflow: "hidden",
        backgroundColor: index === 0 ? ink : RECAP_FIELD_GROUND,
      }}
    >
      {index === 2 && <AlbumField />}
      {index === 1 && artist ? (
        <ArtistPoster artist={artist} content={content} layout={layout} scale={scale} yt={yt} />
      ) : index === 2 && album ? (
        <>
          <View style={box(128, 89, 252, 252)}>
            <RecordArt size={252 * scale} colour={ink} />
          </View>
          {cover(albumCover, 233, 137, 215, -6, content.albumIdentity)}
          {line(copy.topAlbum, 22, 362, 316, 14, 1, true)}
          {line(album.item.title, 19, 386, 322, album.item.title.length > 20 ? 31 : 39, 2)}
          {line(album.item.albumArtist, 22, 484, 316, 17, 1, true)}
          <View style={{ ...box(22, 517, 316, 1), backgroundColor: ink, opacity: 0.5 }} />
          {stat(copy.posterPlays, number(album.countedPlays), 22)}
          {habits && stat(copy.posterHour, copy.hour(habits.peakHour), 188)}
          {habits &&
            line(
              [copy.listenedMost, copy.onWeekday(habits.peakWeekday)].join(" "),
              22,
              604,
              316,
              13,
              1,
              true,
            )}
        </>
      ) : (
        <SummaryPoster content={content} layout={layout} scale={scale} ink={ink} />
      )}
      <View style={box(21, 19, 25, 25)}>
        <WaveMark size={25 * scale} colour={print} />
      </View>
      {line(strings.home.title, 52, 20, 70, 18)}
      {line(recapTitle(recap.period, strings), 122, 20, 216, 18, 1, false, true)}
    </View>
  );
});
