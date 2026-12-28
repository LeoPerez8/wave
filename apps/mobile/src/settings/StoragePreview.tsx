import { SECTION_GAP, SettingsPageRow } from "./SettingsPage";
import { View } from "react-native";
import { Hairline } from "@/catalog/Hairline";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { CardHeading } from "@/overlay/CardHeading";
import { openOverlay } from "@/overlay/overlay";

export function StoragePreview() {
  const { strings } = useLocalisation();
  const s = strings.library.storagePreview;
  const empty = process.env.EXPO_PUBLIC_STORAGE_PREVIEW === "empty";
  const size = empty ? "0 MB" : s.size;
  const summary = ["Wave 320 MB", strings.tabs.songs + " " + size, s.free + " 48 GB"]
    .map((part) => part.replaceAll(" ", "\u00a0"))
    .join(" · ");
  function row(label: string, value: string, sub = false) {
    return (
      <View
        className="flex-row items-center justify-between"
        style={{ minHeight: sub ? 34 : 48, paddingLeft: sub ? 16 : 0, gap: 8 }}
      >
        <Text
          style={{ flexShrink: 1 }}
          variant={sub ? "subheadline" : "body"}
          tone={sub ? "secondary" : "foreground"}
        >
          {label}
        </Text>
        <Text
          variant={sub ? "subheadline" : "body"}
          tone={sub ? "secondary" : "foreground"}
          weight={500}
        >
          {value}
        </Text>
      </View>
    );
  }
  const show = () =>
    openOverlay({
      sheet: true,
      label: s.title,
      render: () => (
        <>
          <CardHeading always>
            <Text variant="title3" weight={500}>
              {s.title}
            </Text>
          </CardHeading>
          {row("Wave", "320 MB")}
          <View style={{ paddingBottom: 12 }}>
            {row(s.app, "120 MB", true)}
            {row(s.data, "150 MB", true)}
            {row(s.cache, "50 MB", true)}
          </View>
          <Hairline />
          {row(empty ? s.empty : s.local, size)}
          <Hairline />
          {row(s.free, "48 GB")}
          {row(s.capacity, "256 GB")}
        </>
      ),
    });
  return (
    <View style={{ marginTop: SECTION_GAP }}>
      <Hairline />
      <SettingsPageRow title={s.title} summary={summary} wrapSummary onPress={show} />
    </View>
  );
}
