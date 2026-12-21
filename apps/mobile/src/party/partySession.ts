import {
  currentEntry,
  partyCleanName,
  partyExpire,
  partyGuestName,
  partySubmit,
  partyStreams,
  ytTrackId,
  ytSongArtist,
  upNext,
  type PartyCatalogueSong,
  type PartyRequest,
} from "@wave/core";

import { currentLocalisation } from "@/localisation/localisation";
import { WaveNative } from "@/native/waveNative";
import { searchPartySongs } from "@/party/partySearch";
import { dontPlayExplicit } from "@/settings/dontPlayExplicit";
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
        currentEntry(queue)?.trackId === request.trackId ||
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
    // The native host needs the track id for its player-to-token map. Only the public fields leave it.
    return {
      songs: page.map((song) => ({
        ...song,
        trackId: ytTrackId(streams.sourceFor(song.id)!.videoId),
      })),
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
    if (entries !== queue.entries) {
      entries = queue.entries;
      positions.clear();
      entries.forEach((entry, index) => {
        if (entry.party) positions.set(entry.key, index);
      });
    }
    for (const [key, source] of party.approved) {
      const id = source.requestId;
      if (!id) continue;
      const at = positions.get(key);
      const failed = current === key && playback.error != null;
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
    const json = JSON.stringify({
      yt: ytMusicEnabled(),
      waiting: party.waiting.map((request) => request.token),
      byGuest,
    });
    if (json !== last) {
      last = json;
      void WaveNative.partyPublish(json).catch(() => {});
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
    const result = partySubmit(candidate, {
      waiting: party.waiting,
      perGuest: party.perGuest,
      playing: currentEntry(queue)?.trackId ?? null,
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
        for (const request of partyState.get()?.waiting ?? [])
          if (request.source === "ytMusic") declinePartyRequest(request.id);
      }
      publish();
    }),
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
