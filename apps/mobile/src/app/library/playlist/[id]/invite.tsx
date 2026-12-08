import { useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { InviteSearchScreen } from "@/collaboration/InviteSearchScreen";
import { useScreenContent } from "@/lib/screenTiming";
import { useShownCollaborations } from "@/library/collaborativePlaylists";
import { parseId } from "@/library/routes";

/** Invite People: the Wave accounts by name, each with Invite, Invited or Member. */
export default function InviteRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const collaboration = useShownCollaborations().get(parseId(id));
  useScreenContent(collaboration !== undefined);
  if (collaboration === undefined) return <View className="flex-1 bg-background" />;
  return <InviteSearchScreen collaboration={collaboration} />;
}
