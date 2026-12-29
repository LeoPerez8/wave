import { useLocalisation } from "@/localisation/localisation";
import {
  editMobileHome,
  type HomeSectionId,
  mobileHomeHidden,
  mobileHomeSectionTitle,
  type MobileHome,
  type HomeArrangementEdit,
} from "@wave/core";
import { useCallback, useState } from "react";

import { ArrangementEditor } from "@/components/ArrangementEditor";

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
  const title = (id: HomeSectionId) => mobileHomeSectionTitle(id, strings);
  return (
    <ArrangementEditor
      shown={arrangement.sections}
      hidden={mobileHomeHidden(arrangement)}
      title={title}
      detail={(id) => (arrangement.newSections?.includes(id) ? strings.home.newSection : null)}
      place={strings.arrangement.home}
      hiddenHeading={strings.home.notOnHome}
      edit={edit}
      onDone={() => done(arrangement)}
    />
  );
}
