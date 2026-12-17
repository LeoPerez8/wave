import IconArrowLeft from "@tabler/icons-react-native/IconArrowLeft";

import { router } from "@/lib/timingRouter";
import { useLocalisation } from "@/localisation/localisation";

import { IconButton } from "./IconButton";
import { TITLE_CONTROL } from "./titleMenu";

/** Back: a pushed screen's header (`ScreenHeader`), or a large title's `leading` control. */
export function BackButton() {
  const { strings } = useLocalisation();
  return (
    <IconButton
      icon={IconArrowLeft}
      size={TITLE_CONTROL}
      label={strings.settings.back}
      onPress={() => router.back()}
    />
  );
}
