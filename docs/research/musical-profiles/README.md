# Musical profiles and smoother Magic Queue transitions

Proposal for review, 13 December 2026. Follows #2079 and #2100. The experiments below do not change playback. The [five draft tickets](tickets.md) describe how to test the proposal.

## Problem statement

A quiet ambient recording and a club track can both be Electronic. Even when a source distinguishes them, Wave can lose that distinction when building a radio candidate. The current queue can stay close to the seed yet jump sharply between consecutive songs.

## Solution

Aim for useful musical evidence on every recording. Keep a profile for each identified recording across its Library and streaming copies. Preserve multiple styles and the strength of the evidence for each. Use the sound of the preceding song to break close calls between recommendations the listener already qualifies for.

### User stories

1. As a listener, I want Ambient and House to stay distinct so my quiet session can stay quiet.
2. As a listener, I want a hybrid track to keep several styles so it can connect different parts of a session.
3. As a listener, I want the same recording to keep its profile when I download it.
4. As a listener, I want a remix, live take or cover to keep its own sound.
5. As a listener, I want more detail behind a broad tag without changing my edits, files or Stats.
6. As a listener, I want unfamiliar songs to keep their chance when Wave knows little about them.
7. As a listener, I want the next batch to follow my last addition and respect the songs I skipped.
8. As a listener, I want the queue to keep its variety and the direction I picked.
9. As a listener, I want music to start immediately and my audio to stay on my device.

## Evidence and limits

The [original pilot](../genre-pilot-report.md) preceded the multi-source classifier. A separate offline analysis used the saved replay decisions and Wave at 9d96bfc2f. Join the fill and replay rows by recording. Keep the 5,736 existing labels and 1,164 newly confirmed decisions separate from 506 provisional and 78 unknown results. The 7,484 identified recordings exclude five unresolved groups. These are frozen sample counts. They do not measure an installed app or establish accuracy.

Count a recording once when its first Core style key differs from every standard family key. Exclude provisional and unknown rows from this style comparison.

| Scenario                                | Recordings with a distinct style | Share of identified recordings |
| --------------------------------------- | -------------------------------: | -----------------------------: |
| Existing style mapping                  |                               46 |                          0.61% |
| Preserve ten additional explicit labels |                               76 |                          1.02% |
| Also accept standalone Ambiente         |                              851 |                         11.37% |

The 30 additions were Pagode (8), Reggaeton (6), K-pop (4), Forró (4), House (3), and one each of Latin rap, J-pop, indie pop, new wave and contemporary soul. Combined labels such as Samba/Pagode cannot identify which style applies. Audit the 775 standalone Ambiente cases before accepting them. A single source category dominates that scenario. Keep broad Dance and Electro labels out of this gain.

A separate simulation used 1,000 synthetic ten-song batches with a preceding track per scenario, eight artists and independent random energy, valence and acousticness. Distance was half the absolute energy difference plus a quarter of each remaining absolute difference. Test adjacent swaps with a total improvement above 0.05 on the two outside edges, complete evidence and no new adjacent artist repeat. Move each song at most once.

| Songs with features | Observable edges | Jumps above 0.5 before | After |
| ------------------- | ---------------: | ---------------------: | ----: |
| 100%                |           10,000 |                  1,392 |   831 |
| 70%                 |            4,948 |                    741 |   556 |

The simulation optimized its own metric. It omitted real radio scores, pool restrictions and listener judgments. Treat these results as motivation for a controlled replay.

## Implementation decisions

### Recording evidence

Use strict identity. Keep ambiguous copies separate. A profile carries families, specific styles, optional sound features and per-claim provenance, confidence and version. Distinguish direct labels, artist and derivative hints, acoustic estimates, conflicts, pending work and unknowns. Multiple sources with one origin get one vote. Invalidate affected claims after edits, rematches or rule changes.

User choices remain authoritative. Honor cleared fields (#2110), offline settings and lookup opt-outs. A broad tag may coexist with finer evidence. Keep the profile device-local and separate from visible genre, Stats and tag writes. A hint alone cannot exclude a candidate. Report processed inventory, usable profiles, named subgenres and comparable transitions separately. Unknown rows count against usable coverage.

### Ordering unpublished recommendations

Start with ordinary Magic Queue. Freeze membership, pool slots, priority tiers, exclusions, artist variety, manual order and first play. Preserve the original order for Wander, shuffle, DJ and Jam. The proposed exception to the current pool order rule permits a single adjacent exchange per song within the same pool and tier when the original scores are close. Calibrate and freeze a score tolerance on development sessions. Keep order when scores or constraints are unavailable.

Use the actual playable queue tail, including manual additions and replacements. Fall back to the current accepted track if the tail is empty. Never anchor to a skipped song. Recheck the tail and session after a skip, removal or edit before appending. Discard stale work. Never rearrange published Up Next entries.

Compare the entering and leaving edges of the pair. Its symmetric internal distance stays unchanged. At the end of a batch compare only the known entering edge. Keep ties and gaps stable. Do not create adjacent artist repeats. Persist the final order and preserve aliases and session learning. Keep the decision deterministic, sliceable and free of network, decoding or inference on the playback path.

### Local sound experiment

Begin with [DJ's cached features](../reccobeats-mood.md). For authorized local files, separately test three ten-second excerpts near the beginning, middle and end. Compare whole-song similarity with outro-to-intro similarity, checking silence, fades, abrupt cuts and live tracks. Evaluate [Discogs-EffNet](https://essentia.upf.edu/models/feature-extractors/discogs-effnet/discogs-effnet-bsdynamic-1.json) as a candidate. Score its 400 style predictions separately from cosine similarity of its 1,280-dimensional representations. Check [model and library terms](https://essentia.upf.edu/licensing_information.html) before use and separately before distribution.

Test desktop first. If justified, measure Android native decoding on the weak profile. Include files with ReplayGain. Record CPU time, memory, storage, battery and interference with playback. Discard decoded audio. Never upload audio or fetch streams for analysis. A new stream without features can still use permitted metadata or keep its original place.

## Testing decisions

Exercise Core through its public API with synthetic fixtures. Check strict versions, multiple styles, Brazilian labels, unknowns, direct and sliced parity, skips, manual tails, batch seams and old session restoration. Test the client database in both arrival orders for Library and stream. Verify identical decisions across phone and desktop. Keep private music, identifiers and per-track results outside the repository.

Freeze candidates, settings and preceding tracks before comparing current order, styles alone, cached features alone and both together. Split calibration and evaluation by artist. Report coverage of all edges, paired changes, displacement, jumps, artist repeats, first-play latency and broken constraints. Separate files, known streams, unseen streams and mixed sessions.

Proposed first listening check: randomize presentation of 40 changed transitions from held-out sessions, including cross-artist and batch boundaries. Allow ties. Ask separately about smoothness and fit to the seed. Require at least 26 smoothness wins out of all 40, at least as many seed-fit wins as losses and zero invariant failures. Report abstentions and the share of all transitions affected. Fewer than 40 comparisons are inconclusive. Repeat on fresh sessions before rollout. Early skips (#2115) are secondary evidence.

## Out of scope

Crossfade, beat matching, new UI, tag writes, a shared catalog, production model distribution and changes to the radio provider. Enabling the experiment for listeners requires a separate decision.
