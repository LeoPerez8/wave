import IconBrandYoutube from "@tabler/icons-react-native/IconBrandYoutube";
import IconCheck from "@tabler/icons-react-native/IconCheck";
import IconX from "@tabler/icons-react-native/IconX";
import { RADIUS, upNext, upNextMove } from "@wave/core";
import { View } from "react-native";

import { Artwork } from "@/catalog/Artwork";
import { SectionHead } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { IconButton } from "@/components/IconButton";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { moveQueueEntry } from "@/playback/actions";
import { queueState } from "@/playback/Queue";
import { useThemeColor } from "@/theme/useThemeColor";

import {
  approvedPartyRequest,
  declinePartyRequest,
  partyApprovedPlace,
  partyState,
  type PartyRequestShown,
} from "./party";

/**
 * Approves [request]: the song goes into Up Next after the approved requests, guests taking
 * turns (Core's `partyInsertIndex`), and its adder cell shows the guest.
 */
export const approvePartyRequest = async (request: PartyRequestShown): Promise<void> => {
  const before = new Set(upNext(queueState.get()).map((entry) => entry.key));
  await request.queue();
  const after = upNext(queueState.get());
  const added = after.find((entry) => !before.has(entry.key));
  const party = partyState.get();
  if (added === undefined || party === null) return;
  const place = partyApprovedPlace(
    party,
    after.filter((entry) => entry !== added).map((entry) => entry.key),
    request.guestId,
  );
  approvedPartyRequest(request, added.key);
  const at = after.indexOf(added);
  if (place !== at) await moveQueueEntry(upNextMove(queueState.get(), added.key, place));
};

function RequestRow({ request }: { request: PartyRequestShown }) {
  const { strings } = useLocalisation();
  const text = strings.party;
  const [secondary] = useThemeColor(["secondary"]);
  return (
    <View className="flex-row items-center" style={{ height: grid.row, gap: CELL * 1.5 }}>
      <Artwork uri={request.artwork ?? undefined} size={CELL * 5} radius={RADIUS.row} />
      <View className="min-w-0 flex-1">
        <Text variant="body" numberOfLines={1}>
          {request.title}
        </Text>
        <View className="flex-row items-center" style={{ gap: CELL * 0.5 }}>
          {request.source === "ytMusic" && (
            <View accessible accessibilityLabel={text.ytMusic}>
              <IconBrandYoutube size={14} color={secondary} strokeWidth={2} />
            </View>
          )}
          <Text variant="subheadline" tone="secondary" numberOfLines={1} className="min-w-0 flex-1">
            {/* Who asked comes first: a long credit cuts at its end, never the guest's name. */}
            {text.requestLine(request.guest, request.more, request.credit)}
          </Text>
        </View>
      </View>
      <IconButton
        icon={IconX}
        tone="secondary"
        label={text.declineRequest(request.title, request.guest)}
        onPress={() => declinePartyRequest(request.id)}
      />
      <IconButton
        icon={IconCheck}
        tone="accent"
        label={text.approveRequest(request.title, request.guest)}
        onPress={() => void approvePartyRequest(request)}
      />
    </View>
  );
}

/** The Queue's Requests section, over Up Next while guests' requests wait: ✕ declines, ✓ approves. */
export function PartyRequestsSection({ waiting }: { waiting: readonly PartyRequestShown[] }) {
  const { strings } = useLocalisation();
  if (waiting.length === 0) return null;
  return (
    <View>
      <SectionHead label={strings.party.waitingHead(waiting.length)} />
      {waiting.map((request) => (
        <RequestRow key={request.id} request={request} />
      ))}
    </View>
  );
}
