import IconChevronRight from "@tabler/icons-react-native/IconChevronRight";
import { useThemeColor } from "@/theme/useThemeColor";
import { View } from "react-native";
import { EntryRow } from "@/catalog/EntryRow";
import { Hairline } from "@/catalog/Hairline";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";
import { CardHeading } from "@/overlay/CardHeading";
import { openOverlay } from "@/overlay/overlay";
import { LibraryShell } from "./LibraryShell";
import { libraryEntryLabel } from "./libraryEntryLabel";

export function StoragePreview() {
  const { strings } = useLocalisation();
  const ink = useThemeColor("secondary");
  const s = strings.library.storagePreview;
  const empty = process.env.EXPO_PUBLIC_STORAGE_PREVIEW === "empty";
  const size = empty ? "0 MB" : s.size;
  const summary = ["Wave 320 MB", strings.tabs.songs + " " + size, s.free + " 48 GB"]
    .map((part) => part.replaceAll(" ", "\u00a0"))
    .join(" · ");
  const categories = [
    ["playlists", empty ? 0 : 18],
    ["artists", 316],
    ["albums", 204],
    ["songs", 2430],
    ["genres", 32],
    ["favorites", 186],
    ["recognized", 7],
    ["followed", undefined],
  ] as const;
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
    <LibraryShell>
      {categories.map(([id, count]) =>
        empty && id !== "playlists" && id !== "followed" ? null : (
          <EntryRow
            key={id}
            label={libraryEntryLabel(id, strings)}
            count={count}
            onPress={() => {}}
          />
        ),
      )}
      <Press accessibilityRole="button" accessibilityLabel={summary} onPress={show}>
        <View
          className="flex-row items-center"
          style={{ minHeight: 48, paddingVertical: 8, gap: 8 }}
        >
          <Text style={{ flex: 1 }} variant="footnote" tone="secondary">
            {summary}
          </Text>
          <IconChevronRight color={ink} size={16} strokeWidth={1.6} />
        </View>
      </Press>
    </LibraryShell>
  );
}
