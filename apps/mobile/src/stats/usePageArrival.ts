import { useState } from "react";

import { useFlightHeading } from "@/motion/FlightLayer";

/**
 * What a page opened by [flight] draws of [read]: undefined, its loading look, until the flight has
 * landed. The rows a read brings take tens of milliseconds to mount, which a flight would miss
 * frames for (#3358).
 */
export function usePageArrival<A>(flight: string, read: A | undefined): A | undefined {
  const flying = useFlightHeading(flight) === "to";
  const [drawn, setDrawn] = useState(!flying);
  if (!drawn && !flying) setDrawn(true);
  return drawn || !flying ? read : undefined;
}
