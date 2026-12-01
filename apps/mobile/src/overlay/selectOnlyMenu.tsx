import { MenuChoices } from "./MenuChoices";
import { openOverlay } from "./overlay";

/**
 * The menu of an item with no other actions (a streamed album, a YT Music
 * playlist on Home): only Select, labelled [label], under [title].
 */
export const openSelectOnlyMenu = (title: string, label: string, onSelect: () => void): void => {
  openOverlay({
    label: title,
    render: (close) => (
      <MenuChoices
        cards={[]}
        entries={[
          {
            action: "select",
            label,
            onPress: () => {
              close();
              onSelect();
            },
          },
        ]}
      />
    ),
  });
};
