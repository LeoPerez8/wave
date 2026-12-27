import { useLocalisation } from "@/localisation/localisation";
import {
  editMobileHome,
  shortHomeArrangement,
  type HomeSectionId,
  mobileHomeHidden,
  mobileHomeSectionTitle,
  type MobileHome,
  type HomeArrangementEdit,
} from "@wave/core";
import { useCallback, useState } from "react";

import { ArrangementEditor } from "@/components/ArrangementEditor";

import { HomeArrangementPreview } from "./HomeArrangementPreview";

/**
 * Home's editor in the card a long press on Home's title opens: the edits
 * stay in the card until Done hands the arrangement to [done]; until then
 * Home stays as it was.
 */
export function HomeEditorCard({
  initial,
  done,
}: {
  initial: MobileHome;
  done: (arrangement: MobileHome) => void;
}) {
  const [arrangement, setArrangement] = useState(initial);
  const edit = useCallback(
    (change: HomeArrangementEdit) => setArrangement((current) => editMobileHome(current, change)),
    [],
  );
  const { strings } = useLocalisation();
  const [move, setMove] = useState<{ from: number; to: number } | null>(null);
  const title = (id: HomeSectionId) => mobileHomeSectionTitle(id, strings);
  return (
    <>
      <HomeArrangementPreview
        arrangement={move ? editMobileHome(arrangement, { move }) : arrangement}
        replace={setArrangement}
        preset={shortHomeArrangement(arrangement)}
        title={title}
      />
      <ArrangementEditor
        shown={arrangement.sections}
        hidden={mobileHomeHidden(arrangement)}
        title={title}
        detail={(id) => (arrangement.newSections?.includes(id) ? strings.home.newSection : null)}
        place={strings.arrangement.home}
        hiddenHeading={strings.home.notOnHome}
        edit={edit}
        onPreviewMove={setMove}
        onDone={() => done(arrangement)}
      />
    </>
  );
}
