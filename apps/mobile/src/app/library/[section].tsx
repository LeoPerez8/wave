import { useLocalSearchParams } from "expo-router";

import { SectionTabScreen } from "@/library/SectionTab";

/**
 * A Library list (Playlists, Artists, Albums, Songs, Genres or Favorites) opened from Library:
 * the section's tab screen with Back before its title, and nothing else different (#2384).
 */
export default function LibrarySectionScreen() {
  const { section } = useLocalSearchParams<{ section: string }>();
  return <SectionTabScreen slug={section} back />;
}
