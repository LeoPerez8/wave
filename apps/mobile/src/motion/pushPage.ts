import type { Href } from "expo-router";

import { router } from "@/lib/timingRouter";

import { withFlight } from "./pageFlight";

/** Pushes [path], with the flight a row that opens it (`useRowPage`) started in the same tap. */
export const pushPage = (path: string): void =>
  router.push(`${path}${withFlight("", path)}` as Href);
