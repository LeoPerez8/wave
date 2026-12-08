import { CardChoiceRow } from "@/catalog/CardChoiceRow";
import { CatalogLine } from "@/catalog/CatalogLine";
import { currentLocalisation } from "@/localisation/localisation";
import { openOverlay } from "@/overlay/overlay";

/** The owner's long press on another member ([name]): their name, then Remove in red. */
export const openMemberCard = (name: string, remove: () => void): void => {
  openOverlay({
    label: name,
    render: (close) => (
      <>
        <CatalogLine>{name}</CatalogLine>
        <CardChoiceRow
          destructive
          divider={false}
          label={currentLocalisation().strings.collaborativeMenu.remove}
          onPress={() => {
            close();
            remove();
          }}
        />
      </>
    ),
  });
};
