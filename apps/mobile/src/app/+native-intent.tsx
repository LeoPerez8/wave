import { routedSystemPath } from "@/library/systemPath";
import { WaveNative } from "@/native/waveNative";

/** expo-router's hook for links Android hands Wave: a tapped song link isn't a route. */
export const redirectSystemPath = (link: Parameters<typeof routedSystemPath>[0]) =>
  routedSystemPath(link, WaveNative);
