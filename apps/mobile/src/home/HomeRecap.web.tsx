import type { RecapPeriod } from "@wave/core";
import { getCanvasParams } from "@/canvas/params";
import { HomeRecap as Card } from "./RecapAnnouncement";

/** Freeze the approved Home frames independently of the snapshot's play history. */
export function HomeRecap({ period }: { period: RecapPeriod | null }) {
  const state = getCanvasParams().state;
  if (state === "home-recap-dismissed") return <Card period={null} />;
  if (state === "home-recap" || state === "home-recap-swipe") {
    return (
      <Card
        period={{ kind: "year", year: 2026 }}
        initialOffset={state === "home-recap-swipe" ? 145 : 0}
      />
    );
  }
  return <Card period={period} />;
}
