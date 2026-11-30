/**
 * Each Tabler icon is imported from its own module (#1592): the package's entry evaluates all of
 * its 6,000 icons the first time any is read, which held Home's first render for most of a second
 * on a weak phone. The package maps `@tabler/icons-react-native/<Icon>` to a declaration file it
 * doesn't ship (`dist/icons/<Icon>.d.ts`; they are in `dist/icons/icons/`), so they are declared
 * here. Import an icon as `import IconX from "@tabler/icons-react-native/IconX"`.
 */
declare module "@tabler/icons-react-native/*" {
  import type { Icon } from "@tabler/icons-react-native";

  const icon: Icon;
  export default icon;
}
