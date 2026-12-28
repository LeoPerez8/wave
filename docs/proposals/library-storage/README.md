# See storage usage in Settings › Library

Draft for visual approval · Android · Figures in the Canvas captures are illustrative.

[Settings › Library](library.png) · [Storage sheet](library-sheet.png) · [Larger text](large.png) · [Empty Library](empty-library.png)

## Problem Statement

I want to know how much space Wave and my music take on this phone and how much room I have left. A download can sit beside music copied from a computer, and a song in my account can have no file here. The Library count alone cannot answer this.

## Solution

In Settings › Library, place a Storage row directly below Music folders and its note, above Skip voice notes and recordings. Follow the existing settings row style, with the three values in the subtitle. The Library tab stays unchanged. In English it reads “Wave 320 MB · Songs 12.4 GB · Free 48 GB”. In Brazilian Portuguese it reads “Wave 320 MB · Músicas 12,4 GB · Livre 48 GB”. Tapping anywhere on it opens the read-only Storage sheet over Settings › Library.

## User Stories

1. As a listener, I want to see all three sizes in the Library settings without opening the sheet so I can decide whether I have room for more music.
2. As someone who copies music to the phone, I want every local Library audio file counted regardless of source so the figure covers my collection.
3. As a Wave account owner, I want songs without a file here excluded so another device's Library cannot inflate this phone's usage.
4. As a new listener, I want to see 0 MB for songs alongside Wave and free space even before adding music.
5. As someone managing music folders, I want storage usage beside those settings so I can check space without leaving the page.
6. As a listener using larger text, I want the summary to wrap to a second line without cutting off values.
7. As a listener, I want to tap the summary to understand the installed app, data and cache portions of Wave's total.
8. As a listener, I want the same sheet to show my local song count and size, available space and phone capacity so I can compare them.
9. As a listener, I want to dismiss the sheet and keep my place in Settings › Library.
10. As a listener, I want current figures when I return and after file changes without having to request a storage scan.

## Implementation Decisions

- Use the existing Settings › Library scroll surface and bottom sheet. Treat the summary as one accessible button. Keep a label with its value when wrapping. Use the existing sheet dismissal gestures, outside tap and Android Back. No actions change storage.
- Wave is installed app bytes plus non-cache app data plus cache. When Android reports data inclusive of cache, subtract cache before presenting the data row. Never add shared music files to Wave. Sum bytes before rounding.
- Use indexed audio sizes for files present in the Library on this device. Count a file once regardless of playlist membership. Exclude missing songs, streams, partial downloads and sidecar files. No new scan on navigation. A scan reconciles changes made outside Wave.
- Read available space and capacity for the phone's internal storage. Other apps and files also occupy space, so the displayed figures need not add up to capacity.
- Refresh on entry to Settings › Library, focus or return from the background, and after committed downloads, deletions and scans. Update an open sheet from the same readings. Keep storage reads off the navigation path and coalesce bursts of changes.
- Proposed fallback: show an em dash for an unavailable measurement, keep independent readings visible and retry on the next refresh. Only a known empty collection says 0 MB.
- Keep labels, plurals and decimal formatting local to English and Brazilian Portuguese. Use decimal MB and GB consistently. No account sync or new permission prompt.

## Testing Decisions

- Through the Library store's public reads, check a mixed fixture of copied and downloaded files, a missing song, repeated playlist membership, deletion, a rescan and an empty Library.
- Through Core's public formatting and storage calculations, check inclusive cache, zero, unavailable values, large sizes, rounding and both languages. For example, 120 MB installed and 200 MB data including 50 MB cache show 120, 150 and 50 MB, totaling 320 MB.
- Use Canvas for both themes, narrow screens, wrapping, empty and populated states, opening and dismissing the sheet. On the ti build compare the breakdown with Android on the same device, exercise refresh with the sheet open and closed, and check TalkBack and scroll position.

## Out of Scope

Cleanup, clearing cache, removing downloads, shortcuts to other settings, a download-only subtotal, per-song breakdowns, a summary on the Library tab and desktop changes.

## Further Notes

This proposal covers Settings › Library only. The earlier Downloads idea remains separate. Canvas uses sample storage figures and a sample local song count. Native reads and live updates belong to implementation after approval.

## Canvas review

On this preview branch set `EXPO_PUBLIC_STORAGE_PREVIEW=full` or `EXPO_PUBLIC_STORAGE_PREVIEW=empty` when starting Canvas. Open `/settings/library?db=empty` and tap the summary. The storage figures are independent of the empty Canvas database used by the surrounding settings. Only the storage interaction is under review.

| Scenario                    | Settings › Library           | Sheet                              |
| --------------------------- | ---------------------------- | ---------------------------------- |
| Galaxy S24+, pt-BR          | [Summary](library.png)       | [Storage](library-sheet.png)       |
| Xiaomi, light, 130% text    | [Summary](large.png)         | [Storage](large-sheet.png)         |
| Galaxy S24+, English        | [Summary](english.png)       | [Storage](english-sheet.png)       |
| No local songs              | [Summary](empty-library.png) | [Storage](empty-library-sheet.png) |
| No local songs, larger text | [Summary](empty-large.png)   | [Storage](empty-large-sheet.png)   |
| No local songs, English     | [Summary](empty-english.png) | [Storage](empty-english-sheet.png) |
