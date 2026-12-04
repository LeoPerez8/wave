import IconMusic from "@tabler/icons-react-native/IconMusic";
import { View } from "react-native";

import { CatalogLine } from "@/catalog/CatalogLine";
import { grid } from "@/catalog/grid";
import { EmptyState } from "@/components/EmptyState";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useScreenContent } from "@/lib/screenTiming";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { LibraryReadFeedback } from "@/library/LibraryReadFeedback";
import { MostPlayedPageRows } from "@/home/HomeSections";
import { useMostPlayedPage } from "@/home/homePageData";
import { useLocalisation } from "@/localisation/localisation";
import { useRenderCount } from "@/perf/perf";

/** Home's all-time Most played list, with the same song rows and actions as its preview. */
export default function MostPlayedPage() {
  useRenderCount("MostPlayedPage");
  const { strings } = useLocalisation();
  const rows = useMostPlayedPage();
  useScreenContent(rows !== undefined);

  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader title={strings.home.sections["most-played"]} />
      {rows === undefined ? (
        <LibraryReadFeedback queryKey="home:mostPlayedPage" list="songs" />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={IconMusic}
          title={strings.stats.noPlays.all}
          message={strings.stats.countedHint}
        />
      ) : (
        <>
          <View style={{ paddingHorizontal: grid.margin, paddingBottom: grid.gutter }}>
            <CatalogLine>{strings.library.songCount(rows.length)}</CatalogLine>
          </View>
          <MostPlayedPageRows rows={rows} />
        </>
      )}
    </View>
  );
}
