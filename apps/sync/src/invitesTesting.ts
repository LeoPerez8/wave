// The accounts, playlist and requests the invite tests share (invites.test.ts, invitesReceived.test.ts).
import assert from "node:assert/strict";
import { addMember } from "./collaborations.ts";
import { type Harness, harness, push } from "./testing.ts";

export const ANA = { sub: "google-sub-1", email: "ana@example.com", name: "Ana Souza" };
export const BO = { sub: "google-sub-2", email: "bo@example.com", name: "Bo Lima" };
export const CY = { sub: "google-sub-3", email: "cy@example.com", name: "Cy Reis" };
export const DI = { sub: "google-sub-4", email: "di@example.com", name: "Dí Melo" };

interface Found {
  readonly accountId: string;
  readonly name: string | null;
  readonly photoUrl: string | null;
}

export const search = (service: Harness, session: string, q: string) =>
  service.request("GET", `/v1/accounts/search?q=${encodeURIComponent(q)}`, { session });

const found = async (service: Harness, session: string, q: string): Promise<Found[]> => {
  const response = await search(service, session, q);
  assert.equal(response.status, 200);
  return ((await response.json()) as { accounts: Found[] }).accounts;
};

export const names = async (service: Harness, session: string, q: string) =>
  (await found(service, session, q)).map((account) => account.name);

export const everyone = async () => {
  const service = await harness();
  const ana = await service.signIn(ANA);
  const bo = await service.signIn(BO);
  const cy = await service.signIn(CY);
  const di = await service.signIn(DI);
  return { service, ana, bo, cy, di };
};

export const playlist = (id: string, name = "Road trip") => ({
  id,
  changedAt: 1,
  phoneId: "phone-a",
  deleted: false,
  name,
  createdAt: 1_700_000_000_000,
});

export const entry = (id: string, playlistId: string, title: string) => ({
  id,
  changedAt: 1,
  phoneId: "phone-a",
  deleted: false,
  playlistId,
  orderKey: id,
  songId: null,
  ytSong: JSON.stringify({
    videoId: `video-${id}`,
    title,
    artists: ["Ana"],
    album: null,
    albumId: null,
    durationMs: 200_000,
    artworkUrl: `https://i.ytimg.com/vi/video-${id}/hqdefault.jpg`,
    explicit: false,
  }),
  addedAt: 100,
});

/** The pending invites the database holds that name [accountId], sent or received. */
export const pendingRows = async (service: Harness, accountId: string): Promise<number> =>
  Number(
    (
      await service.db.execute({
        sql: "SELECT count(*) AS n FROM playlist_invites WHERE account_id = ? OR invited_by = ?",
        args: [accountId, accountId],
      })
    ).rows[0]?.n,
  );

/** The status and error a refusal answers. */
export const refusal = async (response: Response): Promise<[number, unknown]> => [
  response.status,
  ((await response.json()) as { error?: unknown }).error,
];

export const idOf = async (service: Harness, sub: string): Promise<string> =>
  String(
    (await service.db.execute({ sql: "SELECT id FROM accounts WHERE google_sub = ?", args: [sub] }))
      .rows[0]?.id,
  );

export const invite = (
  service: Harness,
  session: string,
  accountId: string,
  playlistId = "list-1",
) =>
  service.request("POST", "/v1/collaboration/invites", {
    session,
    json: { playlistId, accountId },
  });

export const cancel = (
  service: Harness,
  session: string,
  accountId: string,
  playlistId = "list-1",
) =>
  service.request(
    "DELETE",
    `/v1/collaboration/invites?playlist=${playlistId}&account=${encodeURIComponent(accountId)}`,
    { session },
  );

interface SentInvite {
  readonly accountId: string;
  readonly name: string | null;
  readonly photoUrl: string | null;
  readonly invitedBy: string;
  readonly createdAt: number;
}

export const sent = async (service: Harness, session: string, playlistId = "list-1") => {
  const response = await service.request(
    "GET",
    `/v1/collaboration/invites?playlist=${playlistId}`,
    {
      session,
    },
  );
  assert.equal(response.status, 200);
  return ((await response.json()) as { invites: SentInvite[] }).invites;
};

/**
 * Ana owns the collaborative playlist `list-1`, "Road trip", with two songs; Bo is a member, Cy
 * and Di aren't.
 */
export const shared = async () => {
  const { service, ana, bo, cy, di } = await everyone();
  await push(service, ana, {
    playlists: [playlist("list-1")],
    playlistEntries: [entry("e-1", "list-1", "First"), entry("e-2", "list-1", "Second")],
  });
  assert.equal(
    (
      await service.request("POST", "/v1/collaboration", {
        session: ana,
        json: { playlistId: "list-1" },
      })
    ).status,
    200,
  );
  service.now += 1000;
  const ids = {
    ana: await idOf(service, ANA.sub),
    bo: await idOf(service, BO.sub),
    cy: await idOf(service, CY.sub),
    di: await idOf(service, DI.sub),
  };
  assert.equal(await addMember(service.db, "list-1", ids.bo, service.now), true);
  service.now += 1000;
  return { service, ana, bo, cy, di, ids };
};

interface Received {
  readonly playlistId: string;
  readonly playlistName: string | null;
  readonly songCount: number;
  readonly from: { readonly accountId: string; readonly name: string | null };
  readonly createdAt: number;
  readonly members: readonly { readonly accountId: string; readonly self: boolean }[];
  readonly entries: readonly { readonly id: string; readonly title?: unknown }[];
}

export const received = async (service: Harness, session: string): Promise<Received[]> => {
  const response = await service.request("GET", "/v1/invites", { session });
  assert.equal(response.status, 200);
  return ((await response.json()) as { invites: Received[] }).invites;
};

export const answer = (
  service: Harness,
  session: string,
  how: "accept" | "decline",
  playlistId = "list-1",
) => service.request("POST", `/v1/invites/${how}`, { session, json: { playlistId } });

export const members = async (service: Harness, session: string, playlistId = "list-1") => {
  const response = await service.request(
    "GET",
    `/v1/collaboration/members?playlist=${playlistId}`,
    { session },
  );
  return response.status === 200
    ? ((await response.json()) as { members: { accountId: string }[] }).members.map(
        (member) => member.accountId,
      )
    : response.status;
};
