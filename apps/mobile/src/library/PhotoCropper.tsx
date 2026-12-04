/**
 * The crop card of a playlist's image (docs/spec.md, story 54): Change
 * Image opens it on the picked photo, Adjust Image on the original at the
 * last framing, as a glass card in the overlay host. The photo moves under a fixed square, dragged and pinched
 * (Core's `panFraming`, `pinchFraming`, run on the UI thread); outside the
 * square it shows dimmed. Done resolves the framing; Cancel, Back or a tap
 * outside, null.
 */
import {
  CENTRE_FRAMING,
  adjustFraming,
  framingView,
  panFraming,
  pinchFraming,
  type ImageFraming,
} from "@wave/core";
import { useCallback, useContext, useState } from "react";
import { Text, useWindowDimensions, View } from "react-native";
import {
  GestureDetector,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
} from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { artworkUri } from "@wave/client/artworkUri";
import { CELL } from "@/catalog/grid";
import { useLocalisation } from "@/localisation/localisation";
import { TextButton } from "@/components/TextButton";
import { OverlayContentHeight } from "@/overlay/overlay";

import type { CropRequest } from "./PhotoCropperHost";

/** Room around the crop square, in dp. */
const SQUARE_MARGIN = CELL;

/** The crop card's content over [request]'s photo (`framePhoto` opens it). */
export function CropScreen({ request: { photo, framing: start, done } }: { request: CropRequest }) {
  const window = useWindowDimensions();
  const { library } = useLocalisation().strings;
  const height = useContext(OverlayContentHeight);
  // The stage's real size arrives with its first layout.
  const [stage, setStage] = useState({ width: window.width, height: window.width });
  const side = Math.max(1, Math.min(stage.width, stage.height) - SQUARE_MARGIN * 2);
  const squareLeft = (stage.width - side) / 2;
  const squareTop = (stage.height - side) / 2;

  const size = { width: photo.width, height: photo.height };
  const framing = useSharedValue<ImageFraming>(start);
  const [spokenFraming, setSpokenFraming] = useState(start);

  const pan = usePanGesture({
    onUpdate: (event) => {
      "worklet";
      framing.set(panFraming(size, side, framing.get(), event.changeX, event.changeY));
    },
    onFinalize: () => {
      "worklet";
      scheduleOnRN(setSpokenFraming, framing.get());
    },
  });
  const pinch = usePinchGesture({
    onUpdate: (event) => {
      "worklet";
      framing.set(
        pinchFraming(
          size,
          side,
          framing.get(),
          event.scaleChange,
          event.focalX - squareLeft,
          event.focalY - squareTop,
        ),
      );
    },
    onFinalize: () => {
      "worklet";
      scheduleOnRN(setSpokenFraming, framing.get());
    },
  });
  const gestures = useSimultaneousGestures(pan, pinch);

  // Laid out at zoom 1 and scaled from its top-left corner, so a frame only changes the transform.
  const base = framingView(size, side, CENTRE_FRAMING).scale;
  const photoStyle = useAnimatedStyle(() => {
    const view = framingView(size, side, framing.get());
    return {
      transform: [
        { translateX: squareLeft + view.translateX },
        { translateY: squareTop + view.translateY },
        { scale: view.scale / base },
      ],
    };
  });

  const cancel = useCallback(() => done(null), [done]);
  const finish = useCallback(() => done(framing.get()), [done, framing]);

  return (
    <View style={{ height, flexShrink: 1 }}>
      <View className="flex-row items-center justify-between">
        <TextButton label={library.cancel} onPress={cancel} />
        <Text
          accessibilityRole="header"
          className="font-sans text-body font-medium text-foreground"
        >
          {library.moveAndScale}
        </Text>
        <TextButton label={library.done} onPress={finish} />
      </View>
      <GestureDetector gesture={gestures}>
        <View
          className="flex-1 overflow-hidden"
          style={{ minHeight: 0 }}
          accessible
          accessibilityLabel={library.photoFraming}
          accessibilityHint={library.photoFramingHint}
          accessibilityValue={{
            text: library.framingValue(
              spokenFraming.zoom,
              Math.round(spokenFraming.centerX * 100),
              Math.round(spokenFraming.centerY * 100),
            ),
          }}
          accessibilityActions={[
            { name: "moveLeft", label: library.movePhotoLeft },
            { name: "moveRight", label: library.movePhotoRight },
            { name: "moveUp", label: library.movePhotoUp },
            { name: "moveDown", label: library.movePhotoDown },
            { name: "zoomIn", label: library.zoomIn },
            { name: "zoomOut", label: library.zoomOut },
            { name: "reset", label: library.resetFraming },
          ]}
          onAccessibilityAction={({ nativeEvent: { actionName } }) => {
            switch (actionName) {
              case "moveLeft":
              case "moveRight":
              case "moveUp":
              case "moveDown":
              case "zoomIn":
              case "zoomOut":
              case "reset": {
                const next = adjustFraming(size, framing.get(), actionName);
                framing.set(next);
                setSpokenFraming(next);
              }
            }
          }}
          onLayout={(event) => {
            const { width, height } = event.nativeEvent.layout;
            setStage({ width, height });
          }}
        >
          <Animated.Image
            source={{ uri: artworkUri({ artworkPath: photo.path }, "original") }}
            resizeMode="stretch"
            style={[
              {
                position: "absolute",
                left: 0,
                top: 0,
                width: photo.width * base,
                height: photo.height * base,
                transformOrigin: "top left",
              },
              photoStyle,
            ]}
          />
          <Dim left={0} top={0} width={stage.width} height={squareTop} />
          <Dim left={0} top={squareTop + side} width={stage.width} height={squareTop} />
          <Dim left={0} top={squareTop} width={squareLeft} height={side} />
          <Dim left={squareLeft + side} top={squareTop} width={squareLeft} height={side} />
          <View
            pointerEvents="none"
            className="border-foreground"
            style={{
              position: "absolute",
              left: squareLeft,
              top: squareTop,
              width: side,
              height: side,
              borderWidth: 1,
              borderRadius: CELL / 2,
            }}
          />
        </View>
      </GestureDetector>
    </View>
  );
}

/** The photo outside the crop square, faded toward the screen's ground. */
function Dim(frame: { left: number; top: number; width: number; height: number }) {
  return (
    <View
      pointerEvents="none"
      className="bg-background"
      style={{ position: "absolute", opacity: 0.6, ...frame }}
    />
  );
}
