import type { ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";

import { EntryRow } from "@/catalog/EntryRow";
import { CELL } from "@/catalog/grid";
import { TitledSection } from "@/catalog/TitledSection";
import { openStatsDiscovery, openStatsHabits } from "@/library/routes";
import { useLocalisation } from "@/localisation/localisation";
import { MotionSlot } from "@/motion/MotionSlot";

import { useDiscovery } from "./discovery";
import { NewMusic } from "./DiscoveryViews";
import { HoursMap } from "./HabitCharts";
import { useStatsHabits } from "./statsHabitsRead";

/** The charts' room at font scale 1 while they are read: what is text in them, and the rest. */
const HOURS_ROOM = { text: 22 + 16 + 2 * 18, rest: 7 * 20 + 40 };
const DISCOVERY_ROOM = { text: 22 + 18, rest: 52 };

/**
 * A chart of Stats that sums up one of its pages, which its title opens. [chart] is undefined
 * while it isn't read, and null with too little to say: a row opens the page in its place.
 */
function PageChart({
  title,
  page,
  period,
  onOpen,
  chart,
  room,
}: {
  title: string;
  page: string;
  /** The period it covers, whatever Stats' tabs say. */
  period: string;
  onOpen: () => void;
  chart: ReactNode;
  room: { readonly text: number; readonly rest: number };
}) {
  const { strings } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  return (
    <MotionSlot
      swapKey={chart === null ? "empty" : chart === undefined ? "loading" : "ready"}
      ownHeight={chart != null}
    >
      {chart === null ? (
        <View style={{ marginTop: CELL * 2 }}>
          <EntryRow label={page} onPress={onOpen} divider={false} />
        </View>
      ) : (
        <TitledSection
          title={title}
          note={period}
          open={{ hint: strings.stats.opens(page), onPress: onOpen }}
        >
          {chart ?? <View style={{ height: room.text * fontScale + room.rest }} />}
        </TitledSection>
      )}
    </MotionSlot>
  );
}

function HoursChart({ chart }: { chart?: ReactNode }) {
  const { strings } = useLocalisation();
  return (
    <PageChart
      title={strings.statsHabits.hours}
      page={strings.statsHabits.title}
      period={strings.stats.periods.year.label}
      onOpen={openStatsHabits}
      chart={chart}
      room={HOURS_ROOM}
    />
  );
}

function ReadHours() {
  const hours = useStatsHabits()?.hours;
  return <HoursChart chart={hours && <HoursMap hours={hours} />} />;
}

/** Habits' map of hours. Its plays are read once it is [near] the screen, for Habits too. */
export function HoursSection({ near }: { near: boolean }) {
  return near ? <ReadHours /> : <HoursChart />;
}

function DiscoveryChart({ chart }: { chart?: ReactNode }) {
  const { strings } = useLocalisation();
  const { title } = strings.statsDiscovery;
  return (
    <PageChart
      title={title}
      page={title}
      period={strings.stats.periods.month.label}
      onOpen={openStatsDiscovery}
      chart={chart}
      room={DISCOVERY_ROOM}
    />
  );
}

function ReadDiscovery() {
  const newMusic = useDiscovery()?.newMusic;
  return <DiscoveryChart chart={newMusic && <NewMusic newMusic={newMusic} />} />;
}

/** Discovery's New and known, read once it is [near] the screen, for Discovery too. */
export function DiscoverySection({ near }: { near: boolean }) {
  return near ? <ReadDiscovery /> : <DiscoveryChart />;
}
