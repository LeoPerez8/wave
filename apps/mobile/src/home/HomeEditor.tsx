import { useLocalisation } from "@/localisation/localisation";
import {
  editMobileHome,
  mobileHomeHidden,
  mobileHomeSectionTitle,
  type MobileHome,
  type HomeArrangementEdit,
} from "@wave/core";
import { useCallback, useState } from "react";

import { ArrangementEditor } from "@/components/ArrangementEditor";

/**
 * Home's editor: the sections Home shows (drag a handle to reorder, a button
 * removes one), then those it doesn't (a button adds one at the bottom).
 * The caller keeps [arrangement] and applies each [edit]; given
 * [onDone] it's the card's, with Done, and without it Settings › Layout ›
 * Home's page.
 */
function HomeEditor({
  arrangement,
  edit,
  onDone,
}: {
  arrangement: MobileHome;
  edit: (change: HomeArrangementEdit) => void;
  onDone?: (() => void) | undefined;
}) {
  const { strings } = useLocalisation();
  return (
    <ArrangementEditor
      shown={arrangement.sections}
      hidden={mobileHomeHidden(arrangement)}
      title={(id) => mobileHomeSectionTitle(id, strings)}
      detail={(id) => (arrangement.newSections?.includes(id) ? strings.home.newSection : null)}
      place={strings.arrangement.home}
      hiddenHeading={strings.home.notOnHome}
      edit={edit}
      onDone={onDone}
    />
  );
}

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
  return <HomeEditor arrangement={arrangement} edit={edit} onDone={() => done(arrangement)} />;
}
