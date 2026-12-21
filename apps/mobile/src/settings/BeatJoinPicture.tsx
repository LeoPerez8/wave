import { useLocalisation } from "@/localisation/localisation";
import { RADIUS, beatJoinPicture, type BeatLane } from "@wave/core";
import { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";

const TICK = 2;
const TICK_HEIGHT = 16;
/** A lane's height: a caption's line, so its label and its beats share one centre. */
const LANE = 20;
const SOUND = 2;

const at = (beat: number, span: number): `${number}%` => `${(beat / span) * 100}%`;

function Beats({
  lane: { beats, levels, sound },
  span,
  mark,
  ghost,
}: {
  lane: BeatLane;
  span: number;
  mark: string;
  /** A small ring where the playing song's next beat would fall, when the next song isn't on it. */
  ghost?: number;
}) {
  return (
    <View className="justify-center" style={{ height: LANE }}>
      {/* How long the song sounds: a faint line under its beats. */}
      <View
        className={`absolute rounded-full ${mark} opacity-40`}
        style={{
          height: SOUND,
          left: at(sound.from, span),
          width: at(sound.to - sound.from, span),
        }}
      />
      {beats.map((beat, index) => (
        <View
          key={beat}
          className={`absolute rounded-full ${mark}`}
          style={{
            width: TICK,
            // A beat's height is its loudness: across an overlap one fades out as the other fades in.
            height: TICK_HEIGHT * (0.35 + 0.65 * levels[index]!),
            left: at(beat, span),
            marginLeft: -TICK / 2,
          }}
        />
      ))}
      {ghost !== undefined && (
        <View
          className="absolute rounded-full border border-secondary"
          style={{ width: 6, height: 6, left: at(ghost, span), marginLeft: -3 }}
        />
      )}
    </View>
  );
}

/**
 * Under Smart Crossfade's beats slider: the playing song's last beats over the
 * next song's first beats, placed as the slider says, with a filled band where
 * the two overlap (the beats shrinking and growing as they fade) and a grey
 * dashed outline where they pause. Static; screen readers hear
 * the slider's value instead.
 */
export function BeatJoinPicture({ offset }: { offset: number }) {
  const { strings } = useLocalisation();
  const picture = beatJoinPicture(offset);
  const band = picture.overlap ?? picture.pause;
  const lanes = { height: LANE * 2 + CELL / 2 };
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="flex-row pb-3 pt-1"
      style={{ gap: CELL * 1.5 }}
    >
      <View className="justify-between" style={lanes}>
        <Text variant="caption" tone="secondary" numberOfLines={1}>
          {strings.settings.beatLanePlaying}
        </Text>
        <Text variant="caption" tone="secondary" numberOfLines={1}>
          {strings.settings.beatLaneNext}
        </Text>
      </View>
      <View className="flex-1 justify-between" style={lanes}>
        {band && (
          <View
            className={`absolute ${picture.overlap ? "bg-secondary opacity-20" : "border border-dashed border-secondary"}`}
            style={{
              borderRadius: RADIUS.row,
              top: -CELL / 2,
              bottom: -CELL / 2,
              left: at(band.from, picture.span),
              width: at(band.to - band.from, picture.span),
            }}
          />
        )}
        {/* Where the playing song's next beat would fall: "On the beat" lines up here. */}
        <View
          className="absolute bg-separator"
          style={{
            width: 1,
            top: -CELL / 2,
            bottom: -CELL / 2,
            left: at(picture.nextBeatAt, picture.span),
          }}
        />
        <Beats
          lane={picture.current}
          span={picture.span}
          mark="bg-secondary"
          ghost={offset === 0 ? undefined : picture.nextBeatAt}
        />
        <Beats lane={picture.next} span={picture.span} mark="bg-secondary" />
      </View>
    </View>
  );
}
