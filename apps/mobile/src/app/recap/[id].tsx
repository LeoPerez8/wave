import { useScreenContent } from "@/lib/screenTiming";
import { useLocalSearchParams } from "expo-router";
import { router } from "@/lib/timingRouter";

import { usePageFlight } from "@/motion/pageFlight";
import { useRecap } from "@/stats/hooks";
import { RecapStories } from "@/stats/RecapStories";

/** A Recap's stories, opened from Home's Recap card or Stats' Recaps row (`openRecap`). */
export default function RecapScreen() {
  useScreenContent(true);
  const { id } = useLocalSearchParams<{ id: string }>();
  const recap = useRecap(typeof id === "string" ? id : "");
  return <RecapStories recap={recap} flight={usePageFlight()} onClose={() => router.back()} />;
}
