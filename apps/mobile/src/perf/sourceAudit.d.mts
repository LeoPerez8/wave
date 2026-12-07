export interface AuditOptions {
  /** Declaration identities: `path#name`, or `package#name` for a dependency's export. */
  readonly librarySeeds: readonly string[];
  readonly networkSeeds: readonly string[];
  readonly roots: readonly string[];
  readonly boundaries?: readonly string[];
  /**
   * Audit only these paths (and type them against what they import), not every file: a test
   * that plants a file checks what that file adds without auditing the whole app again. The
   * other files' references and asks come from the full audit of the same sources (kept from an
   * earlier audit whose other files are the same texts, else made once), so a planted file that
   * reaches the network through an existing hook is still caught. `library` then lists only the
   * planted files' uses.
   */
  readonly only?: readonly string[];
}
export interface SourceUse {
  readonly owner: string;
  readonly capability: string;
  readonly via: readonly string[];
}
export interface SourceAudit {
  library: SourceUse[];
  network: SourceUse[];
  boundaries: string[];
  missingSeeds: string[];
  /** Each owner's references: the owners it names and the library seeds it uses. */
  follows: ReadonlyMap<string, ReadonlySet<string>>;
}
export const mobileSources: (root: string) => Record<string, string>;
export const auditSources: (
  files: Readonly<Record<string, string>>,
  options: AuditOptions,
) => SourceAudit;
export const rowSubscriptions: (
  audit: SourceAudit,
  options: {
    readonly isRow: (owner: string) => boolean;
    readonly hooks: readonly string[];
    readonly stores: readonly string[];
  },
) => SourceUse[];
/** `capability` is `literal` (a file or artwork-provider URI) or `rawPath`; `via` its code. */
export const handBuiltArtwork: (files: Readonly<Record<string, string>>) => SourceUse[];
/** Every `useMemo`/`useCallback` dependency its function doesn't read, as `file#owner: hook [dep]`. */
export const unreadMemoDependencies: (files: Readonly<Record<string, string>>) => string[];
/** Every `<Text>` given a press prop, owned by its declaration (`capability` `react-native#Text`). */
export const pressedText: (files: Readonly<Record<string, string>>) => SourceUse[];
/**
 * Every `scheduleOnRN`/`runOnJS` a gesture's `onUpdate`/`onChange`, an animated scroll handler
 * or an animated reaction's callback makes whatever the outcome, as
 * `file#owner: handler call(args)` (Performance rule 7).
 */
export const gestureJsCalls: (files: Readonly<Record<string, string>>) => string[];
