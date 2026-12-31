import { memo, useContext, useRef, type ComponentRef, type ReactNode } from "react";
import { Image, View } from "react-native";

import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { Svg, Circle, Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { PlainText } from "@/components/Text";
import {
  formatNumber,
  RADIUS,
  ytSongArtist,
  genreFamilyName,
  recapTitle,
  recapSongTitle,
  type RecapTint,
} from "@wave/core";
import { artworkUri } from "@wave/client/artworkUri";
import { TextButton } from "@/components/TextButton";
import { ArtistImage } from "@/catalog/ArtistImage";
import { Artwork } from "@/catalog/Artwork";
import { WaveMark } from "@/components/WaveMark";
import { useLocalisation } from "@/localisation/localisation";
import { useArtistPhotosEnabled } from "@/settings/artistPhotos";
import { usePlayedArtist } from "./PlayedEntityViews";
import type { StatsTaste } from "./taste";
import type { CoverIdentity } from "@/catalog/songArtwork";
import { FlightEnd, useFlightProgress } from "@/motion/FlightLayer";
import { sceneStep } from "@/motion/sceneStep";
import { ImageCaptureContext, useCapturedImage, type ImageCapture } from "@/share/imageCapture";
import { measureRectNow } from "@/motion/measureRect";
import type { LoadedRecap } from "./Stats";
import type { CoverPlace } from "./recapPath";
import type { DrawCover } from "./recapViewerMotion";
import { StationFlaps } from "./StationBoard";
import { stationBoard } from "./stationFlaps";
import { useRecapFieldImage, useRecapPosterTint } from "./recapFields";

const GROUND = "#101116";
type Expand = (cover: DrawCover, from: CoverPlace | undefined) => void;
type Taste = Pick<StatsTaste, "age" | "decades">;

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
  return {
    highlights: recap.highlights,
    summary,
    artist,
    album,
    discoveries,
    habits,
    songs,
    albumCover,
    albumIdentity,
    artists,
  };
}

/** Over a picture: opens it, saying where its middle is in the window. */
function ExpandButton({
  label,
  onPress,
}: {
  label: string;
  onPress: (middle: { x: number; y: number } | undefined) => void;
}) {
  const place = useRef<ComponentRef<typeof View>>(null);
  return (
    <TextButton
      label={label}
      accessibilityLabel={label}
      className="absolute inset-0"
      onPress={() => {
        const at = measureRectNow(place.current);
        onPress(at && { x: (at.left + at.right) / 2, y: (at.top + at.bottom) / 2 });
      }}
    >
      <View ref={place} collapsable={false} className="absolute inset-0" />
    </TextButton>
  );
}

/** Fixed artboard geometry shared by all poster designs. */
function posterLayout(
  scale: number,
  ink: string,
  number: (value: number) => string,
  lead: ImageCapture["lead"],
  expand: Expand | undefined,
  label: string,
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
    right: boolean | "center" = false,
    spoken?: string,
  ) => (
    <PlainText
      accessibilityLabel={spoken}
      allowFontScaling={false}
      adjustsFontSizeToFit
      minimumFontScale={0.56}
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
        textAlign: right === "center" ? "center" : right ? "right" : "left",
      }}
    >
      {value}
    </PlainText>
  );
  const rule = (y: number) => (
    <View style={{ ...box(21, y, 318, 1), opacity: 0.34, backgroundColor: ink }} />
  );
  const stat = (label: string, value: string, x: number, y: number) => (
    <View style={box(x, y, 151, 65)}>
      {line(label, 0, 0, 151, 13, 1, true)}
      {line(value, 0, 17, 151, value.length > 10 ? 20 : value.length > 7 ? 26 : 32)}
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
  const picture = (
    render: DrawCover,
    x: number,
    y: number,
    size: number,
    angle = 0,
    round = false,
  ) => (
    <View
      style={{
        ...box(x, y, size, size),
        overflow: "hidden",
        borderRadius: round ? (size * scale) / 2 : 0,
        transform: [{ rotate: `${angle}deg` as const }],
      }}
    >
      {render(size * scale, "cover")}
      {expand && (
        <ExpandButton
          label={label}
          onPress={(middle) =>
            expand(render, middle && { ...middle, size: size * scale, angle, round })
          }
        />
      )}
    </View>
  );
  const cover = (
    uri: string | undefined,
    identity: CoverIdentity | undefined,
    x: number,
    y: number,
    size: number,
    angle = 0,
    round = false,
  ) =>
    picture(
      (edge, fit, onReady) => (
        <Artwork
          fit={fit}
          radius={RADIUS.none}
          identity={identity}
          onReady={onReady}
          {...(identity && lead)}
          uri={uri}
          size={edge}
        />
      ),
      x,
      y,
      size,
      angle,
      round,
    );
  return { box, line, stat, ranks, cover, picture, rule, number, ink, scale };
}

type Layout = ReturnType<typeof posterLayout>;
type Content = ReturnType<typeof posterContent>;

/** One vector surface for the grooves, with artwork in the centre label. */
// Two disjoint paths share the same geometry at every poster size.
const grooves = (major: boolean) =>
  Array.from({ length: 22 }, (_, i) => {
    if ((i % 5 === 0) !== major) return "";
    const r = 66 + i * 4.25;
    return `M${160 - r} 160a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
  }).join("");
const majorGrooves = grooves(true);
const minorGrooves = grooves(false);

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
      <Path d={majorGrooves} fill="none" stroke={colour} strokeWidth={1} opacity={0.32} />
      <Path d={minorGrooves} fill="none" stroke={colour} strokeWidth={0.5} opacity={0.16} />
      <Circle cx={160} cy={160} r={62} fill={colour} />
      <Circle cx={160} cy={160} r={6} fill={GROUND} />
    </Svg>
  );
}

function SummaryPoster({
  content,
  layout,
  ink,
}: {
  content: Content;
  layout: Layout;
  ink: string;
}) {
  const { strings } = useLocalisation();
  const copy = strings.recap;
  const { songs, artists, summary, albumCover, highlights } = content;
  const { cover, ranks, stat, line, box, rule, number, scale } = layout;
  const total = number(summary?.minutes ?? 0);
  return (
    <>
      <View style={box(208, 72, 232, 232)}>
        <RecordArt size={232 * scale} colour={ink} />
      </View>
      {songs[0] || content.album
        ? cover(
            songs[0] ? songs[0].cover : albumCover,
            songs[0]?.identity ?? content.albumIdentity,
            282,
            146,
            84,
            0,
            true,
          )
        : null}
      {line(copy.minutesListened, 21, 140, 183, 16, 1, true)}
      {line(total, 17, 159, 184, Math.min(64, 334 / total.length))}
      {highlights && line(strings.stats.plays(highlights.plays), 21, 242, 192, 16, 1, true)}
      {ranks(copy.summaryTopArtists, artists, 21, songs.length ? 150 : 314)}
      {ranks(
        copy.summaryTopSongs,
        songs,
        artists.length ? 186 : 21,
        artists.length ? 153 : 314,
        true,
      )}
      {(highlights || summary?.genre) && rule(515)}
      {highlights && stat(copy.daysWithMusic, number(highlights.days), 21, 531)}
      {summary?.genre &&
        stat(copy.topGenre, genreFamilyName(summary.genre.name, strings), 187, 531)}
    </>
  );
}

function Fade({ layout, artist = false }: { layout: Layout; artist?: boolean }) {
  const { box, scale } = layout;
  const height = artist ? 361 : 150;
  const id = artist ? "portrait" : "sleeve";
  return (
    <View pointerEvents="none" style={box(0, artist ? 0 : 310, 360, height)}>
      <Svg width={360 * scale} height={height * scale}>
        <Defs>
          <LinearGradient id={id} x1="0%" y1="0%" x2="0%" y2="100%">
            {(artist ? [0, 0.24, 0.54, 1] : [0, 1]).map((offset) => (
              <Stop
                key={offset}
                offset={offset}
                stopColor={GROUND}
                stopOpacity={offset === 1 || (artist && offset === 0) ? 1 : 0}
              />
            ))}
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

function RankedPortrait({
  item,
  edge,
  fit,
  onReady,
}: {
  item: NonNullable<Content["artist"]>["item"];
  edge: number;
  fit: "cover" | "contain";
  onReady: Parameters<DrawCover>[2];
}) {
  const photos = useArtistPhotosEnabled();
  const { image, awaitingPhoto } = usePlayedArtist(item, photos);
  const lead = useContext(ImageCaptureContext)?.lead;
  const source = photos ? image : { ...image, imageUrl: null };
  return (
    <ArtistImage
      fit={fit}
      artist={source}
      size={edge}
      large
      shareScale
      square
      awaitingPhoto={awaitingPhoto}
      onReady={lead?.onReady ?? onReady}
    />
  );
}

function ArtistPoster({
  content,
  layout,
  title,
}: {
  content: Content;
  layout: Layout;
  title: string;
}) {
  const copy = useLocalisation().strings.recap;
  const { artist, discoveries } = content;
  if (!artist) return null;
  const { picture, line, stat, number, rule } = layout;
  return (
    <>
      {picture(
        (edge, fit, onReady) => (
          <RankedPortrait item={artist.item} edge={edge} fit={fit} onReady={onReady} />
        ),
        -23,
        -45,
        406,
      )}
      <Fade layout={layout} artist />
      {line(title, 21, 273, 318, 15, 1, true)}
      {line(artist.item.name, 17, 289, 325, 60)}
      {line(copy.posterTime(Math.floor(artist.listenedMs / 60000)), 21, 385, 318, 17, 1, true)}
      {rule(442)}
      {stat(copy.posterPlays, number(artist.countedPlays), 21, 466)}
      {stat(copy.posterDiscoveries, number(discoveries?.count ?? 0), 185, 466)}
      {discoveries && discoveries.artists.length > 0 && (
        <>
          {line(copy.discoveriesList, 21, 552, 318, 14, 1, true)}
          {line(
            discoveries.artists
              .slice(0, 3)
              .map(({ item }) => item.name)
              .join(" · "),
            21,
            578,
            318,
            17,
            2,
          )}
        </>
      )}
    </>
  );
}

function ListeningStats({
  layout,
  y,
  plays,
  minutes,
}: {
  layout: Layout;
  y: number;
  plays: number;
  minutes: number | undefined;
}) {
  const { strings } = useLocalisation();
  const { stat, number } = layout;
  return (
    <>
      {stat(strings.recap.posterPlays, number(plays), 21, y)}
      {minutes !== undefined &&
        stat(
          strings.recap.listeningTime,
          strings.statsListening.clock(
            number(Math.floor(minutes / 60)),
            String(minutes % 60).padStart(2, "0"),
          ),
          185,
          y,
        )}
    </>
  );
}

function SongPoster({
  content,
  layout,
  title,
}: {
  content: Content;
  layout: Layout;
  title: string;
}) {
  const { songs, summary, highlights } = content;
  const song = songs[0];
  if (!song || !summary) return null;
  const { cover, line, rule, box } = layout;
  return (
    <>
      {line(title, 21, 73, 318, 20)}
      {cover(song.cover, song.identity, 65, 120, 230)}
      {line(song.title, 18, 361, 324, 50)}
      {line(song.identity.artist, 21, 421, 318, 21, 1, true)}
      {rule(469)}
      <ListeningStats
        layout={layout}
        plays={summary.songs[0]!.countedPlays}
        minutes={highlights?.songMinutes}
        y={490}
      />
      {songs.length > 1 && rule(558)}
      {songs.slice(1, 3).map(({ id, title: name }, i) => (
        <View key={id} style={box(21, 572 + i * 27, 318, 24)}>
          {line(String(i + 2).padStart(2, "0"), 0, 0, 26, 16)}
          {line(recapSongTitle(name), 32, 0, 286, 16, 1, false, false, name)}
        </View>
      ))}
    </>
  );
}

function AlbumPoster({
  content,
  layout,
  title,
  tint,
}: {
  content: Content;
  layout: Layout;
  title: string;
  tint: RecapTint;
}) {
  const { album, albumCover, albumIdentity, highlights } = content;
  if (!album) return null;
  const { scale, box, cover, line, rule } = layout;
  return (
    <>
      <PosterField tint={tint} />
      <Fade layout={layout} />
      <View style={{ ...box(0, 460, 360, 180), backgroundColor: GROUND }} />
      <View style={box(114, 84, 258, 258)}>
        <RecordArt size={258 * scale} colour={tint.ink} />
      </View>
      {cover(albumCover, albumIdentity, 20, 94, 235, -5.73)}
      {line(title, 21, 365, 318, 15, 1, true)}
      {line(album.item.title, 20, 386, 321, 36, 2)}
      {line(album.item.albumArtist, 21, 481, 318, 18, 1, true)}
      {rule(527)}
      <ListeningStats
        layout={layout}
        plays={album.countedPlays}
        minutes={highlights?.albumMinutes}
        y={546}
      />
    </>
  );
}

/** Leave a true gap for a month or decade with no plays. */
function Bars({
  layout,
  values,
  labels,
  initials = false,
  peak,
  bottom,
  height,
}: {
  layout: Layout;
  values: readonly number[];
  labels: readonly string[];
  initials?: boolean;
  peak: number;
  bottom: number;
  height: number;
}) {
  const { box, ink, line } = layout;
  const step = 324 / values.length;
  const width = step - Math.min(7, step / 5);
  const max = values[peak]!;
  return (
    <>
      {labels.map((label, i) => {
        const value = values[i]!;
        const h = value === 0 ? 0 : Math.max(2, (height * value) / max);
        return (
          <View key={label} style={box(21 + i * step, bottom - height, width, height + 28)}>
            <View
              style={{
                ...box(0, height - h, width, h),
                backgroundColor: ink,
                opacity: i === peak ? 1 : 0.45,
              }}
            />
            {line(
              initials ? label.charAt(0).toUpperCase() : label,
              0,
              height + 8,
              width,
              12,
              1,
              false,
              "center",
              label,
            )}
          </View>
        );
      })}
    </>
  );
}

/** On the artboard: a digit's width on the station board, and the most a letter of the day takes. */
const DIGIT = 93;
const LETTER_PITCH = 25;

function HabitsPoster({
  content,
  layout,
  tint,
  title,
  yearly,
  board,
}: {
  content: Content;
  layout: Layout;
  tint: RecapTint;
  title: string;
  yearly: boolean;
  board: SharedValue<number> | undefined;
}) {
  const copy = useLocalisation().strings.recap;
  const { habits, highlights, summary } = content;
  if (!habits) return null;
  const { box, line, stat, rule, number } = layout;
  const months = highlights?.months ?? [];
  const peak = Math.max(0, ...months);
  const peakIndex = months.indexOf(peak);
  const hour = copy.hour(habits.peakHour);
  const day = copy.dayNames[habits.peakWeekday]!;
  const { digits, suffix, letters } = stationBoard(hour, day);
  const { scale, ink } = layout;
  const pitch = Math.min(LETTER_PITCH, 151 / letters.length);
  // "PM" is two letters as wide as an "h" is tall.
  const small = suffix.length > 1;
  return (
    <>
      <PosterField tint={tint} />
      <View style={{ ...box(0, 0, 360, 640), backgroundColor: "#08091292" }} />
      {line(title, 20, 74, 318, 31)}
      <View accessible accessibilityLabel={hour} style={box(21, 118, 318, 112)}>
        <StationFlaps
          flaps={digits}
          board={board}
          width={DIGIT * scale}
          height={112 * scale}
          gap={6 * scale}
          ink={ink}
        />
        {line(suffix, digits.length * (DIGIT + 6) + 2, small ? 35 : -13, 116, small ? 58 : 108)}
      </View>
      {line(copy.posterHour, 22, 241, 318, 17, 1, true)}
      {rule(294)}
      <View accessible accessibilityLabel={`${copy.peakDay}, ${day}`} style={box(21, 312, 151, 65)}>
        {line(copy.peakDay, 0, 0, 151, 13, 1, true)}
        <View style={box(0, 23, 151, 34)}>
          <StationFlaps
            flaps={letters}
            board={board}
            width={(pitch - 2) * scale}
            height={34 * scale}
            gap={2 * scale}
            ink={ink}
          />
        </View>
      </View>
      {stat(copy.streak, copy.days(habits.longestStreakDays), 185, 312)}
      {rule(389)}
      {yearly && peak > 0 ? (
        <>
          {line(copy.monthlyMinutes, 21, 406, 318, 18)}
          <Bars
            layout={layout}
            values={months}
            labels={copy.monthNames}
            initials
            peak={peakIndex}
            height={97}
            bottom={544}
          />
          {line(copy.peakMonth(peakIndex, peak), 21, 589, 318, 17)}
        </>
      ) : (
        <>
          {summary && stat(copy.minutesListened, number(summary.minutes), 21, 424)}
          {highlights && stat(copy.daysWithMusic, number(highlights.days), 185, 424)}
        </>
      )}
    </>
  );
}

function AgePoster({ layout, taste }: { layout: Layout; taste: Taste }) {
  const { strings } = useLocalisation();
  const copy = strings.recap;
  const { age, decades } = taste;
  if (age === null || !decades) return null;
  const { line, rule, number } = layout;
  const { bars, total, strongest, percent } = decades;
  const plays = bars.map((bar) => bar.plays);
  return (
    <>
      {line(strings.statsTaste.age, 21, 87, 318, 27)}
      {line(number(age), 12, 117, 198, 158)}
      {line(strings.statsTaste.yearsOld, 221, 223, 122, 40)}
      {rule(299)}
      {line(copy.byDecade, 21, 319, 318, 18)}
      <Bars
        layout={layout}
        values={plays}
        labels={bars.map((bar) => String(bar.decade))}
        peak={strongest}
        height={121}
        bottom={484}
      />
      {line(copy.peakDecade(percent, bars[strongest]!.decade), 21, 535, 318, 16, 2)}
      {line(copy.datedPlays(strings.stats.plays(total)), 21, 600, 318, 13, 1, true)}
    </>
  );
}

function PosterField({ tint }: { tint: RecapTint }) {
  const image = useRecapFieldImage(tint);
  const field = image.state === "drawn" ? image.source : undefined;
  // Registers the field by its hue while it's drawing or drawn, so a capture waits for it to
  // load; a field that failed to draw lets the capture go on its dark ground.
  const loaded = useCapturedImage(
    image.state === "failed" ? null : `recap:${tint.field}:${tint.rotation}`,
  );
  return field === undefined ? null : (
    <Image
      source={field}
      style={{ position: "absolute", width: "100%", height: "100%" }}
      resizeMode="stretch"
      onLoadEnd={loaded}
      accessible={false}
    />
  );
}

/** The period's name once the card's headline has landed on it. Unseen, [name] marks the place. */
function LandingName({
  flight,
  name,
  scale,
  ink,
  children,
}: {
  flight: string;
  name: string;
  scale: number;
  ink: string;
  children: ReactNode;
}) {
  const progress = useFlightProgress(flight, 1, true);
  const arrives = useAnimatedStyle(() => ({ opacity: sceneStep(progress.get(), 0.76, 0.92) }));
  return (
    <>
      <View
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        style={{ position: "absolute", right: 21 * scale, top: 18 * scale }}
      >
        <FlightEnd flight={flight} part="title" size={19 * scale} fixed colour={ink} stays>
          <PlainText
            allowFontScaling={false}
            className="font-sans font-bold text-on-recap"
            style={{
              opacity: 0,
              fontSize: 19 * scale,
              lineHeight: 19 * 1.22 * scale,
              letterSpacing: -19 * 0.025 * scale,
              includeFontPadding: false,
            }}
          >
            {name}
          </PlainText>
        </FlightEnd>
      </View>
      <Animated.View style={[{ position: "absolute", inset: 0 }, arrives]}>
        {children}
      </Animated.View>
    </>
  );
}

function PosterHeading({
  layout,
  period,
  allTime,
  flight,
}: {
  layout: Layout;
  period: LoadedRecap["period"];
  allTime: boolean;
  flight: string;
}) {
  const { strings } = useLocalisation();
  const { box, line, scale, ink } = layout;
  const name = line(
    allTime ? strings.stats.periods.all.label : recapTitle(period, strings),
    122,
    allTime ? 23 : 18,
    217,
    allTime ? 14 : 19,
    1,
    false,
    true,
  );
  return (
    <View pointerEvents="none" style={box(0, 0, 360, 56)}>
      <View style={box(20, 18, 25, 25)}>
        <WaveMark size={25 * scale} colour={ink} />
      </View>
      {line(strings.home.title, 51, 18, 70, 19)}
      {flight === "" ? (
        name
      ) : (
        <LandingName flight={flight} name={recapTitle(period, strings)} scale={scale} ink={ink}>
          {name}
        </LandingName>
      )}
    </View>
  );
}

/** The preview and the shared print share a single 360 x 640 artboard. */
export const RecapPoster = memo(function RecapPoster({
  recap,
  index,
  width,
  taste,
  onExpandCover,
  flight = "",
  board,
}: {
  recap: LoadedRecap;
  index: number;
  width: number;
  taste?: Taste | undefined;
  onExpandCover?: Expand | undefined;
  /** The flight whose card grows into this poster. */
  flight?: string | undefined;
  /** How far the hour's station board has come (`useStationBoard`); stopped without it. */
  board?: SharedValue<number> | undefined;
}) {
  const { strings, language } = useLocalisation();
  const copy = strings.recap;
  const scale = width / 360;
  const tint = useRecapPosterTint(index);
  const { ink } = tint;
  const content = posterContent(recap);
  const solid = index === 0 || index === 2 || index === 4;
  const print = solid ? GROUND : ink;
  const layout = posterLayout(
    scale,
    print,
    (value) => formatNumber(language, value),
    useContext(ImageCaptureContext)?.lead,
    onExpandCover,
    copy.expandCover,
  );
  const titles = recap.period.kind === "month" ? copy.monthlyPosterTitles : copy.posterTitles;
  return (
    <View
      style={{
        width,
        height: 640 * scale,
        overflow: "hidden",
        backgroundColor: solid ? ink : GROUND,
      }}
    >
      {index === 1 && <ArtistPoster layout={layout} content={content} title={titles[1]!} />}
      {index === 2 && <SongPoster layout={layout} content={content} title={titles[2]!} />}
      {index === 3 && (
        <HabitsPoster
          layout={layout}
          content={content}
          title={titles[3]!}
          tint={tint}
          yearly={recap.period.kind === "year"}
          board={board}
        />
      )}
      {index === 4 && taste && <AgePoster layout={layout} taste={taste} />}
      {index === 5 && (
        <AlbumPoster layout={layout} content={content} title={titles[5]!} tint={tint} />
      )}
      {index === 0 && <SummaryPoster content={content} layout={layout} ink={ink} />}
      <PosterHeading layout={layout} period={recap.period} allTime={index === 4} flight={flight} />
    </View>
  );
});
