import type { AndroidConfig } from "expo/config-plugins";

type Manifest = AndroidConfig.Manifest.AndroidManifest;

/**
 * MainActivity handles a new text or display size itself. Without these Android recreates it, which
 * starts the router again at Home and drops any selection. React Native draws its texts again on
 * such a change, and `useWindowDimensions` gives JS the new size.
 */
export const handleSizeChanges = (manifest: Manifest): Manifest => {
  const main = manifest.manifest.application?.[0]?.activity?.find(
    (activity) => activity.$["android:name"] === ".MainActivity",
  );
  if (!main) throw new Error("AndroidManifest.xml has no .MainActivity");
  const changes = (main.$["android:configChanges"] ?? "").split("|").filter(Boolean);
  main.$["android:configChanges"] = [...new Set([...changes, "fontScale", "density"])].join("|");
  return manifest;
};
