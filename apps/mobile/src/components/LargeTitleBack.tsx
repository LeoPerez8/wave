import IconArrowLeft from "@tabler/icons-react-native/IconArrowLeft";

import { router } from "@/lib/timingRouter";
import { useLocalisation } from "@/localisation/localisation";

import { IconButton } from "./IconButton";
import { TITLE_CONTROL } from "./titleMenu";

/** Back as a large title's `leading` control: a screen pushed from elsewhere than its tab. */
export function LargeTitleBack() {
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
