import { useState } from "react";

import { useFlightHeading } from "@/motion/FlightLayer";

/**
 * What a page opened by [flight] draws of [read]: undefined, its loading look, until the flight has
 * landed. The rows a read brings take tens of milliseconds to mount, which a flight would miss
 * frames for (#3358). One [atOnce] in memory as the page opens is drawn from its first frame.
 */
export function usePageArrival<A>(
  flight: string,
  read: A | undefined,
  atOnce = false,
): A | undefined {
  const flying = useFlightHeading(flight) === "to";
  const [early] = useState(atOnce && read !== undefined);
  const [drawn, setDrawn] = useState(early || !flying);
  if (!drawn && !flying) setDrawn(true);
  return drawn || !flying ? read : undefined;
}
