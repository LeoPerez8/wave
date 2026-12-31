import {
  collaborativePageMembers,
  MOTION_MS,
  ownMemberLanding,
  type CollaborationMember,
} from "@wave/core";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentRef,
  type RefObject,
} from "react";
import type { View } from "react-native";
import { useSharedValue, withTiming, type SharedValue } from "react-native-reanimated";

import { MemberCircle } from "@/catalog/MemberCircle";
import { endFlight, flights, startFlight } from "@/motion/flight";
import { useFlightAway } from "@/motion/FlightLayer";
import { motionDuration, timingConfig } from "@/motion/motionDuration";
import { useOwnAccount } from "@/sync/ownAccount";

import type { InvitePreview } from "./invites";

const FLIGHT = "invite";
/** How far your picture's path arcs over the songs, in dp. */
const LIFT = 24;

export interface InviteAccepted {
  /**
   * `asking` until the service takes the Accept, so a failure finds the bar whole; `folding` into
   * your picture; `rising` to the members line; `settled`, the bar gone.
   */
  readonly stage: "asking" | "folding" | "rising" | "settled";
  readonly fold: SharedValue<number>;
  /** You as the members line draws you; null without a name, when the bar only folds away. */
  readonly own: { readonly initial: string; readonly photoUrl: string | null } | null;
  /** Your picture at the bar's end. */
  readonly circle: RefObject<ComponentRef<typeof View> | null>;
  readonly circleAway: boolean;
  /** The members with you after them, as the service lists who joins, once you rise; undefined before. */
  readonly members: readonly CollaborationMember[] | undefined;
  readonly you: {
    readonly ref: RefObject<ComponentRef<typeof View> | null>;
    readonly away: boolean;
    readonly landing: boolean;
  };
  /** Call it once the service took the Accept. Resolves with your picture in its place. */
  readonly accept: () => Promise<void>;
}

/** The bar's box, [fold] of the way from [wide] by [tall] to a circle of [side] at its end. */
export const foldedBar = (fold: number, wide: number, tall: number, side: number) => {
  "worklet";
  const eased = fold < 0.5 ? 4 * fold ** 3 : 1 - (2 - 2 * fold) ** 3 / 2;
  const height = tall + (side - tall) * eased;
  return {
    right: ((tall - side) / 2) * eased,
    top: (tall - height) / 2,
    width: wide + (side - wide) * eased,
    height,
    borderRadius: height / 2,
  };
};

/** What an accepted [invite] does to its bar and members line. */
export function useInviteAccepted(invite: InvitePreview | undefined): InviteAccepted {
  const [stage, setStage] = useState<InviteAccepted["stage"]>("asking");
  const account = useOwnAccount(invite !== undefined);
  const self: CollaborationMember = {
    accountId: "self",
    name: account?.name ?? null,
    photoUrl: account?.photoUrl ?? null,
    joinedAt: 0,
    owner: false,
    self: true,
  };
  const { initials, photoUrls } = collaborativePageMembers([self]);
  const own =
    initials[0] === undefined ? null : { initial: initials[0], photoUrl: photoUrls[0] ?? null };
  const fold = useSharedValue(0);
  const circle = useRef<ComponentRef<typeof View>>(null);
  const line = useRef<ComponentRef<typeof View>>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const settle = useRef<() => void>(() => {});
  const members = invite === undefined ? undefined : [...invite.members, self];
  const folded = members !== undefined && ownMemberLanding(members)?.folded === true;
  const joined = stage === "rising" || stage === "settled";

  const accept = useCallback(() => {
    const ms = motionDuration(MOTION_MS.inviteFold);
    setStage(ms === 0 ? "rising" : "folding");
    if (ms > 0) {
      fold.set(withTiming(1, timingConfig(ms)));
      timer.current = setTimeout(() => setStage("rising"), ms);
    }
    return new Promise<void>((resolve) => {
      settle.current = resolve;
    });
  }, [fold]);

  // Both places are laid out in the commit that puts you among the members.
  useLayoutEffect(() => {
    if (stage === "settled") {
      // Among more members than fit, your picture fades away where it landed before the page changes.
      const fading = folded ? motionDuration(MOTION_MS.skipOut) : 0;
      if (fading > 0) {
        const landed = setTimeout(() => settle.current(), fading);
        return () => clearTimeout(landed);
      }
      settle.current();
    }
    if (stage !== "rising") return;
    if (own !== null)
      startFlight(FLIGHT, {
        ms: MOTION_MS.inviteRise,
        parts: {
          you: {
            draw: { node: () => <MemberCircle {...own} size="sheet" /> },
            from: { at: () => circle.current },
            to: { at: () => line.current },
            lift: LIFT,
          },
        },
        onEnd: () => setStage("settled"),
      });
    if (!flights.get().has(FLIGHT)) setStage("settled");
    // oxlint-disable-next-line react/exhaustive-deps -- your picture is the one it folded into.
  }, [stage]);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      endFlight(FLIGHT);
    },
    [],
  );

  return {
    stage,
    fold,
    own,
    circle,
    circleAway: useFlightAway(FLIGHT, "you", "from"),
    members: joined ? members : undefined,
    you: { ref: line, away: useFlightAway(FLIGHT, "you", "to"), landing: stage === "rising" },
    accept,
  };
}
