import IconCloudOff from "@tabler/icons-react-native/IconCloudOff";
import IconWifiOff from "@tabler/icons-react-native/IconWifiOff";

import { EmptyState } from "@/components/EmptyState";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";

/**
 * In the songs' place on an album's or a playlist's page when none could be read: [offline], or
 * no answer, with Try Again.
 */
export function QuietState({ offline, retry }: { offline: boolean; retry: (() => void) | null }) {
  const { strings } = useLocalisation();
  return (
    <>
      <EmptyState
        icon={offline ? IconWifiOff : IconCloudOff}
        title={offline ? strings.library.offline : strings.library.noAnswer}
        message={offline ? strings.library.songsNeedNetwork : strings.library.songsCouldntLoad}
      />
      {retry !== null && <TextButton label={strings.library.tryAgain} onPress={retry} />}
    </>
  );
}
