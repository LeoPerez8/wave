import {
  currentEntry,
  partyCleanName,
  partyExpire,
  partyGuestName,
  partySubmit,
  partyStreams,
  sizedCoverUrls,
  streamedSongCover,
  parseTrackId,
  ytTrackId,
  ytSongArtist,
  upNext,
  type PartyCatalogueSong,
  type PartyRequest,
} from "@wave/core";

import { currentLocalisation } from "@/localisation/localisation";
import { subscribeConnectivity, WaveNative } from "@/native/waveNative";
import { searchPartySongs } from "@/party/partySearch";
import { dontPlayExplicit } from "@/settings/dontPlayExplicit";
import { ytMobileData, ytOnlineAllowedNow } from "@/settings/ytMobileData";
import { subscribeYtMusicEnabled, ytMusicEnabled } from "@/settings/ytMusic";
import { queuePartyStream, queuePartySong } from "@/playback/actions";
import { playbackState } from "@/playback/Player";
import { queueState } from "@/playback/Queue";

import {
  approvedPartyRequest,
  declinePartyRequest,
  partyApprovedPlace,
  partyState,
  receivePartyRequest,
} from "./party";

/** A guest's cover: 56 px on a 3x screen (the phone's `PartyThumbnail.SIDE`). */
const COVER_PIXELS = 168;

// Reconnecting to the player after a failure may provide only its code.
const failedPlayback = (playback: ReturnType<typeof playbackState.get>) =>
  playback.error != null || playback.errorCode != null;

// A failed stream or the ended last song can still occupy the queue cursor.
// A pending start owns its place but is not evidence that the song sounded.
const currentPartySong = (queue: ReturnType<typeof queueState.get>) => {
  const entry = currentEntry(queue);
  const playback = playbackState.get();
  if (!entry) return null;
  if (entry.key !== playback.item?.id) return { entry, playing: false };
  if (failedPlayback(playback) || playback.status === "ended") return null;
  return { entry, playing: playback.isPlaying };
};

// The queue button, swipe, automatic approvals and notification share one ordered writer.
let decisions = Promise.resolve();
export const decideRequest = (id: string, approve: boolean): void => {
  decisions = decisions
    .then(async () => {
      const party = partyState.get();
      const request = party?.waiting.find((each) => each.id === id);
      if (!party || !request) return;
      const queue = queueState.get();
      const next = upNext(queue);
      if (
        !approve ||
        (request.source === "ytMusic" && !ytMusicEnabled()) ||
        partyExpire([request], Date.now()).expired.length ||
        currentPartySong(queue)?.entry.trackId === request.trackId ||
        next.some((each) => each.trackId === request.trackId)
      ) {
        declinePartyRequest(id);
        return;
      }
      const place = partyApprovedPlace(
        party,
        next.map((entry) => entry.key),
        request.guestId,
      );
      await request.queue({
        after: next[place - 1]?.key ?? null,
        before: next[place]?.key ?? null,
      });
      if (partyState.get()?.address !== party.address) return;
      const added = queueState
        .get()
        .entries.find(
          (entry) =>
            entry.party && entry.trackId === request.trackId && Number(entry.key) >= queue.nextKey,
        );
      if (!added) declinePartyRequest(id);
      else approvedPartyRequest(request, added.key);
    })
    .catch(() => declinePartyRequest(id));
};

type Offered = PartyCatalogueSong & { trackId: string; artwork: string | null };
type PublicStatus = {
  status: "waiting" | "queued" | "playing" | "played" | "missed";
  position?: number;
};

/** Keep names, browser ids and Library ids on the host. Only random receipts leave it. */
export function listenForRequests(songs: readonly Offered[]) {
  const streams = partyStreams();
  const tokensByTrack = new Map(songs.map((song) => [song.trackId, song.id]));
  // Hold only stream positions that are actually in Up Next. New search
  // results can then populate them without walking the queue again.
  const streamPlaces = new Map<string, number>();
  let queued: Record<string, number> = Object.create(null);
  let placesChanged = false;
  let live = true;
  let generation = 0;
  const search = async (query: string) => {
    const before = generation;
    if (!ytMusicEnabled() || !live) return { unavailable: true };
    const matches = await searchPartySongs(query);
    if (!matches || !live || generation !== before) return { unavailable: true };
    const tokens = await WaveNative.partyTokens(matches.length);
    if (!live || generation !== before || !ytMusicEnabled()) return { unavailable: true };
    const page = streams.offer(matches, dontPlayExplicit(), tokens);
    for (const song of page) {
      const place = streamPlaces.get(ytTrackId(streams.sourceFor(song.id)!.videoId));
      if (place !== undefined && queued[song.id] !== place) {
        queued[song.id] = place;
        placesChanged = true;
      }
    }
    if (placesChanged) publish();
    // The native host needs the track id for its player-to-token map and the cover's address to
    // download it. Only the public fields leave it.
    return {
      songs: page.map((song) => {
        const source = streams.sourceFor(song.id)!;
        const cover = streamedSongCover(source);
        return {
          ...song,
          trackId: ytTrackId(source.videoId),
          cover: cover && sizedCoverUrls(cover, COVER_PIXELS)[0],
        };
      }),
    };
  };
  const catalogue = new Map(songs.map((song) => [song.id, song]));
  const numbers = new Map<string, number>();
  const receipts = new Map<string, PublicStatus>();
  const participants = new Map<string, readonly string[]>();
  const heard = new Set<string>();
  let previous = new Set<string>();
  let last = "";
  // The queue can hold the whole Library. Recompute guest positions only on queue edits.
  let entries: ReturnType<typeof queueState.get>["entries"] | undefined;
  let cursor = -1;
  const positions = new Map<string, number>();
  const publish = () => {
    const party = partyState.get();
    if (!party) return;
    const waiting = new Set(party.waiting.map((each) => each.id));
    for (const id of previous) {
      if (waiting.has(id)) continue;
      void WaveNative.partyCancel(id).catch(() => {});
      receipts.set(id, { status: "missed" });
    }
    previous = waiting;
    for (const request of party.waiting) {
      receipts.set(request.id, { status: "waiting" });
      participants.set(request.id, [request.guestId, ...request.plusOnes]);
    }
    const queue = queueState.get();
    const playback = playbackState.get();
    const current = playback.item?.id;
    if (entries !== queue.entries || cursor !== queue.index) {
      entries = queue.entries;
      cursor = queue.index;
      positions.clear();
      streamPlaces.clear();
      queued = Object.create(null);
      placesChanged = true;
      entries.forEach((entry, index) => {
        if (entry.party) positions.set(entry.key, index);
        if (index <= cursor) return;
        const local = tokensByTrack.get(entry.trackId);
        if (local !== undefined) {
          queued[local] ??= index - cursor;
        } else if (!streamPlaces.has(entry.trackId)) {
          const ref = parseTrackId(entry.trackId);
          if (ref?.kind !== "yt") return;
          streamPlaces.set(entry.trackId, index - cursor);
          const token = streams.tokenFor(ref.videoId);
          if (token !== undefined) queued[token] = index - cursor;
        }
      });
    }
    for (const [key, source] of party.approved) {
      const id = source.requestId;
      if (!id) continue;
      const at = positions.get(key);
      const failed = current === key && failedPlayback(playback);
      if (current === key && playback.isPlaying && !failed) heard.add(id);
      if (
        at === undefined ||
        at < queue.index ||
        failed ||
        (current === key && playback.status === "ended")
      )
        receipts.set(id, { status: heard.has(id) ? "played" : "missed" });
      else if (current === key && heard.has(id)) receipts.set(id, { status: "playing" });
      else receipts.set(id, { status: "queued", position: Math.max(1, at - queue.index) });
    }
    const byGuest: Record<string, Record<string, PublicStatus>> = Object.create(null);
    for (const [id, receipt] of receipts) {
      for (const guest of participants.get(id) ?? []) {
        (byGuest[guest] ??= Object.create(null))[id] = receipt;
      }
    }
    const status = {
      yt: ytMusicEnabled(),
      // Whether the phone may download YouTube Music covers for the guests now.
      covers: ytMusicEnabled() && ytOnlineAllowedNow(),
      waiting: party.waiting.map((request) => request.token),
      byGuest,
    };
    const json = JSON.stringify(status);
    if (placesChanged || json !== last) {
      last = json;
      const snapshot = placesChanged ? JSON.stringify({ ...status, queued }) : json;
      placesChanged = false;
      void WaveNative.partyPublish(snapshot).catch(() => {});
    }
    if (heard.size !== party.played) partyState.set({ ...party, played: heard.size });
  };
  const expire = () => {
    const party = partyState.get();
    if (!party) return;
    const { expired } = partyExpire(party.waiting, Date.now());
    for (const request of expired) declinePartyRequest(request.id);
  };
  const submit = (id: string, token: string, guestId: string, name: string | null) => {
    expire();
    const party = partyState.get();
    const stream = ytMusicEnabled() ? streams.sourceFor(token) : undefined;
    if (stream?.explicit && dontPlayExplicit()) return { kind: "missed" };
    const song = stream
      ? {
          title: stream.title,
          credit: ytSongArtist(stream),
          trackId: ytTrackId(stream.videoId),
          artwork: stream.artworkUrl,
        }
      : catalogue.get(token);
    if (!party || !song) return { kind: "missed" };
    const candidate: PartyRequest = {
      id,
      trackId: song.trackId,
      title: song.title,
      credit: song.credit,
      source: stream ? "ytMusic" : "library",
      guestId,
      at: Date.now(),
      plusOnes: [],
    };
    const queue = queueState.get();
    const current = currentPartySong(queue);
    if (current?.entry.trackId === song.trackId && !current.playing)
      return { kind: "queued", position: 1 };
    const result = partySubmit(candidate, {
      waiting: party.waiting,
      perGuest: party.perGuest,
      playing: current?.entry.trackId ?? null,
      upNext: upNext(queue).map((each) => each.trackId),
    });
    if (result.kind === "queued") return result;
    if (result.kind === "yours") return { request: result.requestId };
    if (result.kind !== "accepted" && result.kind !== "vote")
      return { kind: result.kind, limit: party.perGuest };
    const number = numbers.get(guestId) ?? numbers.size + 1;
    numbers.set(guestId, number);
    if (result.kind === "vote") {
      const voted = result.request;
      partyState.set({
        ...party,
        waiting: party.waiting.map((each) =>
          each.id === voted.id
            ? { ...each, plusOnes: voted.plusOnes, more: voted.plusOnes.length }
            : each,
        ),
      });
      return { request: voted.id };
    }
    const text = currentLocalisation().strings.party;
    const guest = partyGuestName(
      { id: guestId, name: partyCleanName(name ?? ""), number },
      text.guest,
    );
    receivePartyRequest({
      ...candidate,
      token,
      guest,
      more: 0,
      artwork: song.artwork,
      queue: (at) => (stream ? queuePartyStream(stream, at) : queuePartySong(song.trackId, at)),
    });
    if (party.approveEach) {
      void WaveNative.partyNotify(
        id,
        text.title,
        text.notification(guest, song.title),
        text.approve,
        text.decline,
      ).catch(() => {});
    } else decideRequest(id, true);
    return { request: id };
  };
  const subscription = WaveNative.addListener("onParty", (event) => {
    if (event.action === "search") {
      void search(event.query)
        .catch(() => ({ unavailable: true }))
        .then((result) => WaveNative.partyReply(event.id, JSON.stringify(result)))
        .catch(() => {});
    } else if (event.action === "request") {
      const result = submit(event.id, event.token, event.guest, event.name);
      void WaveNative.partyReply(event.id, JSON.stringify(result)).catch(() => {});
    } else decideRequest(event.id, event.action === "approve");
  });
  const stop = [
    subscribeYtMusicEnabled(() => {
      generation++;
      if (!ytMusicEnabled()) {
        streams.clear();
        entries = undefined;
        for (const request of partyState.get()?.waiting ?? [])
          if (request.source === "ytMusic") declinePartyRequest(request.id);
      }
      publish();
    }),
    subscribeConnectivity(publish),
    ytMobileData.subscribe(publish),
    partyState.subscribe(publish),
    queueState.subscribe(publish),
    playbackState.subscribe(publish),
  ];
  return {
    expire,
    stop: () => {
      live = false;
      subscription.remove();
      for (const unsubscribe of stop) unsubscribe();
    },
  };
}
