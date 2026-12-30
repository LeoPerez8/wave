import IconBrandYoutube from "@tabler/icons-react-native/IconBrandYoutube";
import { RADIUS } from "@wave/core";
import { View } from "react-native";

import { Artwork } from "@/catalog/Artwork";
import { CELL, grid } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { useThemeColor } from "@/theme/useThemeColor";

import type { PartyRequestShown } from "./party";

/** What a waiting request shows: its cover, its title and who asked for it. */
export function RequestFace({ request }: { request: PartyRequestShown }) {
  const { strings } = useLocalisation();
  const text = strings.party;
  const [secondary] = useThemeColor(["secondary"]);
  return (
    <View className="flex-1 flex-row items-center" style={{ gap: CELL * 1.5 }}>
      <Artwork uri={request.artwork ?? undefined} size={grid.rowCover} radius={RADIUS.row} />
      <View className="min-w-0 flex-1">
        <Text variant="subheadline" weight={500} numberOfLines={1}>
          {request.title}
        </Text>
        <View className="flex-row items-center" style={{ gap: CELL * 0.5 }}>
          {request.source === "ytMusic" && (
            <View accessible accessibilityLabel={text.ytMusic}>
              <IconBrandYoutube size={14} color={secondary} strokeWidth={2} />
            </View>
          )}
          <Text variant="footnote" tone="secondary" numberOfLines={1} className="min-w-0 flex-1">
            {/* Who asked comes first: a long credit cuts at its end, never the guest's name. */}
            {text.requestLine(request.guest, request.more, request.credit)}
          </Text>
        </View>
      </View>
    </View>
  );
}
