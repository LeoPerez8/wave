import { ytPageSectionFace, type Catalogue, type YtPageSectionNote } from "@wave/core";
import { Text, View } from "react-native";

import { CELL } from "@/catalog/grid";
import { SectionHead } from "@/catalog/CatalogLine";
import { TrackSkeletons } from "@/catalog/Skeletons";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";

const quietLine = (note: Exclude<YtPageSectionNote, "loading">, { library }: Catalogue): string => {
  switch (note) {
    case "allInLibrary":
      return library.allInLibrary;
    case "noSongs":
      return library.noSongsOnline;
    case "notFound":
      return library.notFoundOnline;
    case "offline":
      return library.ytSectionOffline;
    case "failed":
      return library.ytSectionNoAnswer;
  }
};

/**
 * Prototype for #1700 and #1701: the "YT Music" section ending an album or artist page, in
 * place of their Library | Online toggle (Core's `ytPageSectionFace`). Not asked yet, a quiet
 * See on YT Music entry asks ([onAsk]); asked, skeletons, then the quiet line with Try again
 * where it can help. [children] is YouTube Music's part once there is one.
 */
export function YtPageSection({
  asks,
  asked,
  note,
  onAsk,
  leading,
  children,
}: {
  asks: boolean;
  asked: boolean;
  note: YtPageSectionNote | null;
  onAsk: () => void;
  leading: "number" | "card";
  children?: React.ReactNode;
}) {
  const { strings } = useLocalisation();
  const face = ytPageSectionFace({ asks, asked, note });
  if (face.kind === "content" && children == null) return null;
  return (
    <View style={{ paddingTop: CELL * 2 }}>
      <SectionHead label={strings.library.ytMusicSection} />
      {face.kind === "offer" ? (
        <TextButton label={strings.library.seeOnYtMusic} onPress={onAsk} className="self-start" />
      ) : face.kind === "loading" ? (
        <TrackSkeletons leading={leading} />
      ) : face.kind === "quiet" ? (
        <View className="flex-row items-center justify-between" style={{ minHeight: CELL * 6 }}>
          <Text className="flex-1 font-sans text-footnote text-secondary">
            {quietLine(face.note, strings)}
          </Text>
          {face.retry && <TextButton label={strings.library.tryAgain} onPress={onAsk} />}
        </View>
      ) : (
        children
      )}
    </View>
  );
}
