import { editSongShortcuts, MAX_MENU_CARDS, SONG_SHORTCUTS, type SongShortcut } from "@wave/core";
import { useState } from "react";

import { ArrangementEditor } from "@/components/ArrangementEditor";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { openOverlay } from "@/overlay/overlay";

import { getSongShortcuts, setSongShortcuts } from "./songShortcuts";

function SongShortcutEditor({ close }: { close: () => void }) {
  const { strings } = useLocalisation();
  const [shown, setShown] = useState(getSongShortcuts);
  return (
    <ArrangementEditor<SongShortcut>
      shown={shown}
      hidden={SONG_SHORTCUTS.filter((id) => !shown.includes(id))}
      title={(id) => strings.itemActions.labels[id]}
      place={strings.arrangement.songMenu}
      hiddenHeading={strings.arrangement.otherActions}
      edit={(change) => setShown((current) => editSongShortcuts(current, change))}
      canAdd={shown.length < MAX_MENU_CARDS}
      canRemove={shown.length > 1}
      note={strings.arrangement.songMenuNote}
      onDone={() => {
        setSongShortcuts(shown);
        close();
      }}
    />
  );
}

export const openSongShortcutEditor = (): void => {
  openOverlay({
    label: currentLocalisation().strings.settings.layoutPages.songMenu,
    render: (close) => <SongShortcutEditor close={close} />,
  });
};
