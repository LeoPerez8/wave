import { useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { CollaborationScreen } from "@/collaboration/CollaborationScreen";
import { useScreenContent } from "@/lib/screenTiming";
import { useShownCollaborations } from "@/library/collaborativePlaylists";
import { usePlaylist } from "@/library/hooks";
import { parseId } from "@/library/routes";

/** A collaborative playlist's Collaboration screen: its members, invites and way out. */
export default function CollaborationRoute() {
  const { id, overPlaylist } = useLocalSearchParams<{ id: string; overPlaylist?: string }>();
  const playlistId = parseId(id);
  const detail = usePlaylist(playlistId);
  const collaboration = useShownCollaborations().get(playlistId);
  useScreenContent(detail !== undefined);
  if (detail == null || collaboration === undefined)
    return <View className="flex-1 bg-background" />;
  return (
    <CollaborationScreen
      playlist={detail.playlist}
      items={detail.items}
      collaboration={collaboration}
      overPlaylist={overPlaylist === "1"}
    />
  );
}
