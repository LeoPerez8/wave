import type { Icon } from "@tabler/icons-react-native";
import IconBooks from "@tabler/icons-react-native/IconBooks";
import IconCircleMinus from "@tabler/icons-react-native/IconCircleMinus";
import IconCode from "@tabler/icons-react-native/IconCode";
import IconDownload from "@tabler/icons-react-native/IconDownload";
import IconHistory from "@tabler/icons-react-native/IconHistory";
import IconLayoutGrid from "@tabler/icons-react-native/IconLayoutGrid";
import IconPalette from "@tabler/icons-react-native/IconPalette";
import IconPlayerPlay from "@tabler/icons-react-native/IconPlayerPlay";
import IconQuote from "@tabler/icons-react-native/IconQuote";
import IconSwipe from "@tabler/icons-react-native/IconSwipe";
import IconUser from "@tabler/icons-react-native/IconUser";
import IconUserCheck from "@tabler/icons-react-native/IconUserCheck";
import IconVersions from "@tabler/icons-react-native/IconVersions";
import type { SettingsIcon } from "@wave/core";
import { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { useThemeColor } from "@/theme/useThemeColor";

/** Keep the former tile's column so row titles and separators stay in place. */
const GLYPH_COLUMN = CELL * 4;
const GLYPH = 20;
/** Between a row's glyph and its title. */
export const SETTINGS_GLYPH_GAP = CELL * 2;

const GLYPHS: Readonly<Record<SettingsIcon, Icon>> = {
  books: IconBooks,
  userCheck: IconUserCheck,
  circleMinus: IconCircleMinus,
  history: IconHistory,
  palette: IconPalette,
  layout: IconLayoutGrid,
  swipe: IconSwipe,
  play: IconPlayerPlay,
  quote: IconQuote,
  download: IconDownload,
  user: IconUser,
  code: IconCode,
  versions: IconVersions,
};

/** A Settings page's row leads with a plain glyph in the secondary text tone. */
export function SettingsGlyph({ icon }: { icon: SettingsIcon }) {
  const Glyph = GLYPHS[icon];
  const glyph = useThemeColor("secondary");
  return (
    <View
      className="items-center justify-center"
      style={{ width: GLYPH_COLUMN, height: GLYPH_COLUMN }}
    >
      <Glyph size={GLYPH} color={glyph} strokeWidth={1.75} />
    </View>
  );
}
