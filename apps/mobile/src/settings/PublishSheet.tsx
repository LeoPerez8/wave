import IconWorldUpload from "@tabler/icons-react-native/IconWorldUpload";
import {
  ICON,
  lookAuthor,
  lookAuthorLine,
  type LookPublishOffer,
  type LookRow,
  type WaveAccount,
} from "@wave/core";
import { View } from "react-native";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
import { presentOverlay } from "@/overlay/overlay";

import { AccountPhoto } from "./AccountPhoto";
import { LOOK_SCREEN, LookScreen } from "./LookScreen";

/** The Publish sheet's offer (Core's `lookPublishOffer` when it isn't Unpublish or sign-in). */
export type PublishSheetOffer = Extract<LookPublishOffer, { kind: "sheet" }>;

/** What the Publish sheet shows: the Look, the offer, and the account whose name and photo it carries. */
export interface PublishRequest {
  readonly look: LookRow;
  readonly offer: PublishSheetOffer;
  readonly account: WaveAccount;
}

/**
 * Opens the Publish sheet (#1838) and gives whether Publish was tapped: false for Cancel, Back or
 * a tap outside. At the limit its Publish is off.
 */
export const askPublish = (request: PublishRequest): Promise<boolean> =>
  presentOverlay<boolean>({
    label: request.offer.heading,
    dismissed: false,
    render: (finish) => <PublishSheet request={request} finish={finish} />,
  });

/**
 * The Publish sheet: its heading; the card as others will see it (the mini screen, the name, the
 * account's Google photo and name, as the gallery lists it) beside the note that anyone using Wave can find and apply it,
 * and how many are published; then Cancel and Publish.
 */
function PublishSheet({
  request: { look, offer, account },
  finish,
}: {
  request: PublishRequest;
  finish: (publish: boolean) => void;
}) {
  const { strings } = useLocalisation();
  // As the gallery will list it: the name and photo, never the email.
  const author = lookAuthor(account);
  const line = lookAuthorLine(author);
  return (
    <>
      <CatalogLine header className="mb-2">
        {offer.heading}
      </CatalogLine>
      <View className="flex-row items-start" style={{ gap: CELL * 2 }}>
        <View
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          style={{ width: LOOK_SCREEN.width }}
        >
          <LookScreen snapshot={look.snapshot} />
          <Text variant="footnote" numberOfLines={1} className="mt-1.5">
            {look.name}
          </Text>
          <View className="mt-0.5 flex-row items-center" style={{ gap: CELL / 2 }}>
            <AccountPhoto name={line} photoUrl={author.photoUrl} size={CELL * 2} />
            <Text variant="caption" tone="secondary" numberOfLines={1} className="flex-1">
              {line}
            </Text>
          </View>
        </View>
        <View className="flex-1">
          <Text variant="subheadline" tone="secondary">
            {offer.notice}
          </Text>
          <Text variant="subheadline" style={{ marginTop: CELL }}>
            {offer.line}
          </Text>
        </View>
      </View>
      <View className="flex-row" style={{ gap: CELL * 1.5, marginTop: CELL * 2 }}>
        <TextButton
          label={strings.looks.cancel}
          variant="pill"
          onPress={() => finish(false)}
          className="flex-1 items-center"
        />
        <TextButton
          label={strings.looks.publish}
          variant="pill"
          selected
          disabled={!offer.allowed}
          onPress={() => finish(true)}
          className="flex-1 items-center"
        >
          {(color) => (
            <View className="flex-row items-center" style={{ gap: CELL / 2 }}>
              <IconWorldUpload
                size={ICON.menu.size}
                strokeWidth={ICON.button.stroke}
                color={color}
              />
              <Text variant="body" weight={500} tone="none" style={{ color }}>
                {strings.looks.publish}
              </Text>
            </View>
          )}
        </TextButton>
      </View>
    </>
  );
}
