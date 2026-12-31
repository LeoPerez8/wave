import IconCheck from "@tabler/icons-react-native/IconCheck";
import IconX from "@tabler/icons-react-native/IconX";
import { MOTION_MS } from "@wave/core";
import { useLayoutEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, View } from "react-native";
import Animated, { FadeOut, LayoutAnimationConfig } from "react-native-reanimated";

import { SectionHead } from "@/catalog/CatalogLine";
import { CELL } from "@/catalog/grid";
import { IconButton } from "@/components/IconButton";
import { useLocalisation } from "@/localisation/localisation";
import { confirmAction } from "@/overlay/alert";
import { SwipeableRow, swipeAccessibility, type RowSwipe } from "@/catalog/SwipeableRow";
import { enterContent } from "@/motion/MotionSlot";
import { MotionSwap } from "@/motion/MotionSwap";
import { measureRectNow } from "@/motion/measureRect";
import { useReducedMotion } from "@/motion/motionDuration";
import { rowTransition } from "@/motion/rowTransition";

import { requestShows, requestSwiped } from "./acceptedRequest";
import { type PartyRequestShown } from "./party";
import { decideRequest } from "./partySession";
import { RequestFace } from "./RequestFace";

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
  const reduced = useReducedMotion();
  const view = useRef<ComponentRef<typeof View>>(null);
  // Accepted by its button, it flies to its place (`useRequestLanding`) and fades nowhere.
  const [approved, setApproved] = useState(false);
  useLayoutEffect(() => requestShows(request.id, () => measureRectNow(view.current)), [request.id]);
  const approve = () => decideRequest(request.id, true);
  const decline = () => decideRequest(request.id, false);
  const swipe: RowSwipe = {
    right: {
      action: "playNext",
      icon: IconCheck,
      label: text.approve,
      accessibilityLabel: text.approveRequest(request.title, request.guest),
      leaves: true,
      run: () => {
        requestSwiped(request.id);
        approve();
      },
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
      exiting={reduced || approved ? undefined : FadeOut.duration(MOTION_MS.rowRemoval)}
    >
      <SwipeableRow swipe={swipe}>
        <View
          ref={view}
          collapsable={false}
          className="flex-row items-center"
          style={{ height, gap: CELL * 1.5 }}
        >
          <Pressable
            accessible
            className="flex-1"
            style={{ height }}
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
            <RequestFace request={request} />
          </Pressable>
          <IconButton
            icon={IconCheck}
            tone="accent"
            label={text.approveRequest(request.title, request.guest)}
            onPress={() => {
              setApproved(true);
              approve();
            }}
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
