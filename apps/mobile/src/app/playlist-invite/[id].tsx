import { useLocalSearchParams } from "expo-router";

import { InvitePreviewScreen } from "@/collaboration/InvitePreviewScreen";
import { useReceivedInvite } from "@/collaboration/invites";
import { useScreenContent } from "@/lib/screenTiming";

/** A received invite's preview, from Library › Playlists' invites or its notification. */
export default function InvitePreviewRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const invite = useReceivedInvite(id);
  useScreenContent(true);
  return <InvitePreviewScreen invite={invite} />;
}
