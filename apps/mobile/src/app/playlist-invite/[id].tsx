import { useLocalSearchParams } from "expo-router";

import { InvitePreviewScreen } from "@/collaboration/InvitePreviewScreen";
import { useReceivedInvites } from "@/collaboration/invites";
import { useScreenContent } from "@/lib/screenTiming";

/** A received invite's preview, from Library › Playlists' invites or its notification. */
export default function InvitePreviewRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const invite = useReceivedInvites().find((each) => each.id === id);
  useScreenContent(true);
  return <InvitePreviewScreen invite={invite} />;
}
