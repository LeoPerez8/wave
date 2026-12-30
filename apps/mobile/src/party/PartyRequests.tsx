import IconBrandYoutube from "@tabler/icons-react-native/IconBrandYoutube";
import IconCheck from "@tabler/icons-react-native/IconCheck";
import IconX from "@tabler/icons-react-native/IconX";
import { MOTION_MS, RADIUS } from "@wave/core";
import { Pressable, View } from "react-native";
import Animated, { FadeOut, LayoutAnimationConfig } from "react-native-reanimated";

import { Artwork } from "@/catalog/Artwork";
import { SectionHead } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { IconButton } from "@/components/IconButton";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { confirmAction } from "@/overlay/alert";
import { SwipeableRow, swipeAccessibility, type RowSwipe } from "@/catalog/SwipeableRow";
import { enterContent } from "@/motion/MotionSlot";
import { MotionSwap } from "@/motion/MotionSwap";
import { useReducedMotion } from "@/motion/motionDuration";
import { rowTransition } from "@/motion/rowTransition";
import { useThemeColor } from "@/theme/useThemeColor";

import { type PartyRequestShown } from "./party";
import { decideRequest } from "./partySession";

function RequestRow({
  request,
  height,
  moving,
}: {
  request: PartyRequestShown;
  height: number;
  moving: boolean;
}) {
  const { strings } = useLocalisation();
  const text = strings.party;
  const [secondary] = useThemeColor(["secondary"]);
  const reduced = useReducedMotion();
  const approve = () => decideRequest(request.id, true);
  const decline = () => decideRequest(request.id, false);
  const swipe: RowSwipe = {
    right: {
      action: "playNext",
      icon: IconCheck,
      label: text.approve,
      accessibilityLabel: text.approveRequest(request.title, request.guest),
      leaves: true,
      run: approve,
    },
    left: {
      action: "removeFromPlaylist",
      icon: IconX,
      label: text.decline,
      accessibilityLabel: text.declineRequest(request.title, request.guest),
      leaves: true,
      run: decline,
    },
  };
  return (
    <Animated.View
      layout={reduced ? undefined : rowTransition}
      entering={moving ? enterContent : undefined}
      exiting={reduced ? undefined : FadeOut.duration(MOTION_MS.rowRemoval)}
    >
      <SwipeableRow swipe={swipe}>
        <View className="flex-row items-center" style={{ height, gap: CELL * 1.5 }}>
          <Pressable
            accessible
            className="flex-1 flex-row items-center"
            style={{ gap: CELL * 1.5, height }}
            {...swipeAccessibility(swipe, undefined, undefined)}
            onLongPress={() =>
              void confirmAction({
                title: text.declineRequest(request.title, request.guest),
                message: request.credit,
                action: { label: text.decline, destructive: true },
              }).then((ok) => {
                if (ok) decline();
              })
            }
          >
            <Artwork uri={request.artwork ?? undefined} size={grid.rowCover} radius={RADIUS.row} />
            <View className="min-w-0 flex-1">
              <Text variant="subheadline" weight={500} numberOfLines={1}>
                {request.title}
              </Text>
              <View className="flex-row items-center" style={{ gap: CELL * 0.5 }}>
                {request.source === "ytMusic" && (
                  <View accessible accessibilityLabel={text.ytMusic}>
                    <IconBrandYoutube size={14} color={secondary} strokeWidth={2} />
                  </View>
                )}
                <Text
                  variant="footnote"
                  tone="secondary"
                  numberOfLines={1}
                  className="min-w-0 flex-1"
                >
                  {/* Who asked comes first: a long credit cuts at its end, never the guest's name. */}
                  {text.requestLine(request.guest, request.more, request.credit)}
                </Text>
              </View>
            </View>
          </Pressable>
          <IconButton
            icon={IconCheck}
            tone="accent"
            label={text.approveRequest(request.title, request.guest)}
            onPress={approve}
          />
        </View>
      </SwipeableRow>
    </Animated.View>
  );
}

/**
 * Guests' waiting requests, between History and Up Next. [arriving] as the first one comes, so the
 * whole section comes in; [moving] while the Queue is in sight.
 */
export function PartyRequestsSection({
  waiting,
  height,
  arriving = false,
  moving = false,
}: {
  waiting: readonly PartyRequestShown[];
  height: number;
  arriving?: boolean;
  moving?: boolean;
}) {
  const { strings } = useLocalisation();
  if (waiting.length === 0) return null;
  return (
    <Animated.View entering={arriving && moving ? enterContent : undefined}>
      <MotionSwap swapKey={strings.party.waitingHead(waiting.length)} wraps>
        <SectionHead label={strings.party.waitingHead(waiting.length)} />
      </MotionSwap>
      <LayoutAnimationConfig skipEntering>
        {waiting.map((request) => (
          <RequestRow height={height} key={request.id} request={request} moving={moving} />
        ))}
      </LayoutAnimationConfig>
    </Animated.View>
  );
}
