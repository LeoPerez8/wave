# Unused strings check

CI's static checks fail on a catalogue entry (`packages/core/src/catalogue/`) that nothing reads,
and name it. Remove the entry in both languages. Run it from the repository root; it takes about
10 to 15 seconds:

```sh
node scripts/ci/unused-strings.ts
```

## What counts as read

`scripts/ci/unused-strings.ts` asks the workspace's TypeScript (its `typescript/unstable/sync` API)
which entry each name in the code belongs to, so another object's `.title` doesn't hide an unused
one. It opens the phone's, the desktop's and `scripts/perf`'s projects, with Core, the client, the
canvas and the scripts they load. A test, or the Portuguese file, doesn't count as a reader.
That API is unstable, so a TypeScript upgrade may break the check.

- `strings.library.songs`, and `const { songs } = strings.library`.
- A computed name, `strings.library[tab]`: each entry the key's type allows, or the whole group when
  the type is only `string`. A group spread into an object is read whole.
- A group passed as another type (`words: { readonly disc: … }`): the names read off a type the
  group fits. A type that fits by chance can hide an unused entry.
- Files outside those projects, by name: JavaScript that imports a catalogue file, and for the
  `native` group Kotlin's `NativeText.get("…")` and the `wave_…` resources.

## Exemptions

`EXEMPT` in the script lists the entries or groups the check can't see being read, such as a name
that arrives from a server or a group read with `Object.values`, each with its reason. An exemption that is no longer needed fails too.

Fallow doesn't look inside an object, so it can't do this check.
