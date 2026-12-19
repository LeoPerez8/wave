import { useLocalSearchParams } from "expo-router";

import { LibraryHealthDuplicates } from "@/settings/LibraryHealthDuplicates";

/** Library Health › Duplicates: every group, or one (`group`, a file of it) opened alone. */
export default function LibraryHealthDuplicatesScreen() {
  const { group } = useLocalSearchParams<{ group?: string }>();
  return <LibraryHealthDuplicates group={group === undefined ? null : Number(group)} />;
}
