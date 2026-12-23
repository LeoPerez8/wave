import { useEffect } from "react";

import { router } from "@/lib/timingRouter";

/**
 * A link that names no page of Wave's leads Home, in place of expo-router's own English
 * "Unmatched Route" page. The tabs under it come forward, so Home isn't mounted twice.
 */
export default function UnknownLink(): null {
  useEffect(() => router.dismissTo("/"), []);
  return null;
}
