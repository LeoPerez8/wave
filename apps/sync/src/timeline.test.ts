import assert from "node:assert/strict";
import { test } from "node:test";
import { addMember } from "./collaborations.ts";
import { migrate } from "./migrations.ts";
import { freshDatabase, harness, push, requestAccountDeletion } from "./testing.ts";

const row = (id: string) => ({
  id,
  at: 1_700_000_000_000,
  sequence: 0,
  kind: "baseline",
  authorId: null,
  complete: true,
  before: [],
  after: [{ id: "entry-1", songKey: "r:one", title: "One", artists: ["A"], source: "library" }],
});

test("playlist timeline is idempotent, visible to members, and hidden state stays private", async () => {
  const service = await harness();
  const owner = await service.signIn();
  await push(service, owner, {
    playlists: [
      { id: "list-1", changedAt: 1, phoneId: "p", deleted: false, name: "List", createdAt: 1 },
    ],
  });
  const record = row("action-1");
  assert.equal(
    (
      await service.request("PUT", "/v1/timeline?playlist=list-1", {
        session: owner,
        json: { action: record },
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await service.request("PUT", "/v1/timeline?playlist=list-1", {
        session: owner,
        json: { action: record },
      })
    ).status,
    200,
  );
  const firstHide = await service.request("PUT", "/v1/timeline?playlist=list-1", {
    session: owner,
    json: { actionId: "action-1", hidden: true, changedAt: 20, phoneId: "p1" },
  });
  assert.equal(firstHide.status, 204);
  const answer = await service.request("GET", "/v1/timeline?playlist=list-1", { session: owner });
  assert.deepEqual(await answer.json(), {
    actions: [
      {
        ...record,
        sequence: 1,
        authorId: (await service.db.execute("SELECT id FROM accounts")).rows[0]?.id,
      },
    ],
    cursor: "1",
    more: false,
    hidden: [{ actionId: "action-1", hidden: true, changedAt: 20, phoneId: "p1" }],
  });
});

test("timeline routes refuse a playlist the account cannot see", async () => {
  const service = await harness();
  const owner = await service.signIn();
  const stranger = await service.signIn({ sub: "google-sub-2", email: "bo@example.com" });
  await push(service, owner, {
    playlists: [
      { id: "list-1", changedAt: 1, phoneId: "p", deleted: false, name: "List", createdAt: 1 },
    ],
  });
  assert.equal(
    (await service.request("GET", "/v1/timeline?playlist=list-1", { session: stranger })).status,
    404,
  );
  assert.equal(
    (
      await service.request("PUT", "/v1/timeline?playlist=list-1", {
        session: stranger,
        json: { action: row("a") },
      })
    ).status,
    404,
  );
});

test("viewer hide and reveal changes converge by stamp and are shared only with that account", async () => {
  const service = await harness();
  const owner = await service.signIn();
  const sameAccountOtherDevice = await service.signIn();
  const stranger = await service.signIn({ sub: "google-sub-2", email: "bo@example.com" });
  await push(service, owner, {
    playlists: [
      { id: "list-1", changedAt: 1, phoneId: "p", deleted: false, name: "List", createdAt: 1 },
    ],
  });
  await service.request("PUT", "/v1/timeline?playlist=list-1", {
    session: owner,
    json: { action: row("action-1") },
  });
  const state = (hidden: boolean, changedAt: number, phoneId: string) => ({
    actionId: "action-1",
    hidden,
    changedAt,
    phoneId,
  });
  await service.request("PUT", "/v1/timeline?playlist=list-1", {
    session: owner,
    json: state(true, 20, "p1"),
  });
  await service.request("PUT", "/v1/timeline?playlist=list-1", {
    session: sameAccountOtherDevice,
    json: state(false, 10, "p2"),
  });
  const kept = (await (
    await service.request("GET", "/v1/timeline?playlist=list-1", {
      session: sameAccountOtherDevice,
    })
  ).json()) as { hidden: unknown[] };
  assert.deepEqual(kept.hidden, [state(true, 20, "p1")]);
  await service.request("PUT", "/v1/timeline?playlist=list-1", {
    session: sameAccountOtherDevice,
    json: state(false, 30, "p2"),
  });
  const revealed = (await (
    await service.request("GET", "/v1/timeline?playlist=list-1", { session: owner })
  ).json()) as { hidden: unknown[] };
  assert.deepEqual(revealed.hidden, [state(false, 30, "p2")]);
  assert.equal(
    (await service.request("GET", "/v1/timeline?playlist=list-1", { session: stranger })).status,
    404,
  );
});

test("members keep shared history and private visibility through an owner transfer", async () => {
  const service = await harness();
  const owner = await service.signIn();
  const member = await service.signIn({ sub: "google-sub-2", email: "bo@example.com" });
  await push(service, owner, {
    playlists: [
      { id: "list-1", changedAt: 1, phoneId: "p", deleted: false, name: "List", createdAt: 1 },
    ],
  });
  assert.equal(
    (
      await service.request("POST", "/v1/collaboration", {
        session: owner,
        json: { playlistId: "list-1" },
      })
    ).status,
    200,
  );
  const ids = await service.db.execute("SELECT id, email FROM accounts");
  const memberId = String(ids.rows.find((entry) => entry.email === "bo@example.com")?.id);
  assert.equal(await addMember(service.db, "list-1", memberId, service.now), true);
  assert.equal(
    (
      await service.request("PUT", "/v1/timeline?playlist=list-1", {
        session: owner,
        json: { action: row("owner-action") },
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await service.request("PUT", "/v1/timeline?playlist=list-1", {
        session: member,
        json: { action: row("member-action") },
      })
    ).status,
    200,
  );
  const state = { actionId: "owner-action", hidden: true, changedAt: 20, phoneId: "phone" };
  const path = "/v1/timeline?playlist=list-1";
  assert.equal((await service.request("PUT", path, { session: member, json: state })).status, 204);
  const visibility = async (session: string) => {
    const response = await service.request("GET", path + "&since=2&hiddenSince=0", { session });
    return ((await response.json()) as { hidden: unknown[] }).hidden;
  };
  assert.deepEqual(await visibility(owner), []);
  assert.deepEqual(await visibility(member), [state]);
  const answer = await service.request("GET", "/v1/timeline?playlist=list-1&since=0", {
    session: member,
  });
  assert.equal(answer.status, 200);
  const first = (await answer.json()) as {
    actions: { id: string }[];
    cursor: string;
    more: boolean;
  };
  assert.equal(first.actions.length, 1);
  assert.equal((await requestAccountDeletion(service, owner)).status, 204);
  assert.equal(first.more, true);
  assert.deepEqual(await visibility(member), [state]);
  const nextResponse = await service.request(
    "GET",
    `/v1/timeline?playlist=list-1&since=${first.cursor}`,
    { session: member },
  );
  const next = (await nextResponse.json()) as { actions: { id: string }[]; more: boolean };
  assert.equal(next.more, false);
  assert.deepEqual([...first.actions, ...next.actions].map(({ id }) => id).toSorted(), [
    "member-action",
    "owner-action",
  ]);
});
test("timeline limits apply per side to personal playlists and to both collaboration roles", async () => {
  const service = await harness({ limits: { maxPlaylistEntries: 3, maxCollaborativeEntries: 2 } });
  const owner = await service.signIn();
  const member = await service.signIn({ sub: "other", email: "other@example.com" });
  await push(service, owner, {
    playlists: [
      { id: "list", changedAt: 1, phoneId: "p", deleted: false, name: "List", createdAt: 1 },
    ],
  });
  const check = async (session: typeof owner, limit: number, id: string) => {
    const put = (json: unknown) =>
      service.request("PUT", "/v1/timeline?playlist=list", { session, json });
    const songs = Array.from({ length: limit }, (_, i) => ({ id: String(i) }));
    const action = { ...row(id), before: songs, after: songs };
    assert.equal(
      (await put({ action: { ...action, before: [...songs, { id: "extra" }] } })).status,
      400,
    );
    const first = await put({ fragment: action, part: 0, parts: 2 });
    assert.equal(first.status, 202);
    const { upload } = (await first.json()) as { upload: string };
    const fragment = { ...action, before: [], after: [{ id: "extra" }] };
    assert.equal((await put({ fragment, upload, part: 1, parts: 2 })).status, 400);
    assert.equal((await put({ action })).status, 200);
  };
  await check(owner, 3, "personal");
  const shared = await service.request("POST", "/v1/collaboration", {
    session: owner,
    json: { playlistId: "list" },
  });
  assert.equal(shared.status, 200);
  const account = await service.db.execute(
    "SELECT id FROM accounts WHERE email='other@example.com'",
  );
  assert.ok(await addMember(service.db, "list", String(account.rows[0]?.id), service.now));
  await check(owner, 2, "owner");
  await check(member, 2, "member");
});

test("a multi-megabyte version is published once, only after every part arrives", async () => {
  const service = await harness();
  const session = await service.signIn();
  const stranger = await service.signIn({ sub: "other", email: "other@example.com" });
  await push(service, session, {
    playlists: [
      { id: "large", changedAt: 1, phoneId: "p", deleted: false, name: "Large", createdAt: 1 },
    ],
  });
  const path = "/v1/timeline?playlist=large";
  const songs = Array.from({ length: 12_000 }, (_, i) => ({
    ...row("a").after[0],
    id: String(i),
    title: "界".repeat(6),
  }));
  const action = { ...row("big"), kind: "move", before: songs, after: songs.toReversed() };
  const put = (json: unknown) => service.request("PUT", path, { session, json });
  assert.ok(Buffer.byteLength(JSON.stringify(action)) > 2 ** 21);
  assert.equal((await put({ action })).status, 413);
  const payload = (part: number, upload?: string) => ({
    part,
    parts: 6,
    upload,
    fragment: {
      ...action,
      before: action.before.slice(part * 2000, part * 2000 + 2000),
      after: action.after.slice(part * 2000, part * 2000 + 2000),
    },
  });
  const first = await put(payload(0));
  assert.equal(first.status, 202);
  const stale = (await first.json()) as { upload: string };
  const restart = await put(payload(0));
  const { upload } = (await restart.json()) as { upload: string };
  assert.equal((await put(payload(1, stale.upload))).status, 400);
  assert.equal(
    (await service.request("PUT", path, { session: stranger, json: payload(1, upload) })).status,
    404,
  );
  assert.equal((await put(payload(5, upload))).status, 400);
  assert.equal(
    (await service.request("GET", path + "&sequence=1&part=0", { session })).status,
    404,
  );
  const read = async () =>
    (await service.request("GET", path, { session })).json() as Promise<{
      actions: { parts: number; sequence: number }[];
      cursor: string;
    }>;
  assert.equal((await read()).cursor, "0");
  for (let i = 1; i < 6; i++)
    assert.equal((await put(payload(i, upload))).status, i === 5 ? 200 : 202);
  assert.equal((await put(payload(5, upload))).status, 200);
  assert.equal((await put(payload(0))).status, 200);
  const page = await read();
  assert.equal(page.actions.length, 1);
  assert.equal(page.actions[0]?.sequence, 1);
  assert.equal(page.actions[0]?.parts, 6);
  const partPath = path + "&sequence=1&part=";
  assert.equal((await service.request("GET", partPath + "0", { session: stranger })).status, 404);
  const before: unknown[] = [],
    after: unknown[] = [];
  for (let i = 0; i < 6; i++) {
    const response = await service.request("GET", partPath + i, { session });
    const data = (await response.json()) as { before: unknown[]; after: unknown[] };
    before.push(...data.before);
    after.push(...data.after);
  }
  assert.deepEqual({ before, after }, { before: action.before, after: action.after });
});

test("personal histories and their parts survive another owner's account deletion", async () => {
  const service = await harness();
  const ana = await service.signIn();
  const bo = await service.signIn({ sub: "bo", email: "bo@example.com" });
  const path = "/v1/timeline?playlist=copy";
  const read = async (session: string) =>
    (await service.request("GET", path, { session })).json() as Promise<{
      cursor: string;
      hidden: unknown[];
    }>;
  for (const [session, title] of [
    [ana, "Ana"],
    [bo, "Bo"],
  ] as const) {
    await push(service, session, {
      playlists: [
        { id: "copy", changedAt: 1, phoneId: "p", deleted: false, name: title, createdAt: 1 },
      ],
    });
    assert.equal((await read(session)).cursor, "0");
    const fragment = { ...row("same"), after: [{ title }] };
    const put = (json: unknown) => service.request("PUT", path, { session, json });
    const first = await put({ fragment, part: 0, parts: 2 });
    assert.equal(first.status, 202);
    const { upload } = (await first.json()) as { upload: string };
    assert.equal((await put({ fragment, part: 1, parts: 2, upload })).status, 200);
    assert.equal((await read(session)).cursor, "1");
    assert.equal(
      (await put({ actionId: "same", hidden: true, changedAt: 1, phoneId: "p" })).status,
      204,
    );
  }
  const part = async (session: string) =>
    (await service.request("GET", path + "&sequence=1&part=0", { session })).json();
  assert.deepEqual(await part(ana), { before: [], after: [{ title: "Ana" }] });
  assert.equal((await requestAccountDeletion(service, ana)).status, 204);
  assert.deepEqual(await part(bo), { before: [], after: [{ title: "Bo" }] });
  assert.equal((await read(bo)).hidden.length, 1);
});

test("migration keeps a unique history and rolls back on ambiguous ownership", async () => {
  const db = await freshDatabase({ until: "0034_playlist_timeline_parts" });
  const service = await harness({}, db);
  const owner = await service.signIn();
  const other = await service.signIn({ sub: "other", email: "other@example.com" });
  for (const session of [owner, other])
    await push(service, session, {
      playlists: [
        { id: "legacy", changedAt: 1, phoneId: "p", deleted: false, name: "Legacy", createdAt: 1 },
      ],
    });
  await db.execute({
    sql: "INSERT INTO playlist_timeline_actions VALUES ('legacy','a',?,1)",
    args: [JSON.stringify(row("a"))],
  });
  await db.execute("INSERT INTO playlist_timeline_sequences VALUES ('legacy',1)");
  await db.execute(
    "INSERT INTO playlist_timeline_hidden SELECT 'legacy','a',id,1,5,'p' FROM accounts WHERE email<>'other@example.com'",
  );
  await assert.rejects(migrate(db), /timeline_owners/);
  await db.execute(
    "DELETE FROM playlists WHERE account_id=(SELECT id FROM accounts WHERE email='other@example.com')",
  );
  await migrate(db);
  const page = await service.request("GET", "/v1/timeline?playlist=legacy", { session: owner });
  assert.deepEqual(await page.json(), {
    actions: [{ ...row("a"), sequence: 1 }],
    cursor: "1",
    more: false,
    hidden: [{ actionId: "a", hidden: true, changedAt: 5, phoneId: "p" }],
  });
});

test("viewer changes page independently after the last action", async () => {
  const service = await harness({ limits: { maxRequestsPerMinute: 200 } });
  const session = await service.signIn();
  const second = await service.signIn();
  await push(service, session, {
    playlists: [
      { id: "history", changedAt: 1, phoneId: "p", deleted: false, name: "List", createdAt: 1 },
    ],
  });
  const path = "/v1/timeline?playlist=history";
  const put = async (json: unknown) => service.request("PUT", path, { session, json });
  const state = (id: number, hidden = true) => ({
    actionId: String(id),
    hidden,
    phoneId: "p",
    changedAt: hidden ? 10 : 20,
  });
  for (let i = 0; i < 65; i++) {
    assert.equal((await put({ action: row(String(i)) })).status, 200);
    assert.equal((await put(state(i))).status, 204);
  }
  const get = async (query: string) =>
    (await service.request("GET", path + query, { session: second })).json() as Promise<{
      hidden: unknown[];
      hiddenCursor: string;
      more: boolean;
      cursor: string;
    }>;
  assert.deepEqual((await get("&since=0")).hidden, [state(0)]);
  assert.equal((await get("&since=65")).hidden.length, 64);
  const first = await get("&since=65&hiddenSince=0");
  assert.equal(first.hidden.length, 64);
  assert.equal(first.more, true);
  assert.equal(first.cursor, "65");
  const last = await get("&since=65&hiddenSince=" + first.hiddenCursor);
  assert.deepEqual(last.hidden, [state(64)]);
  assert.equal(last.more, false);
  await put(state(0, false));
  const reveal = await get("&since=65&hiddenSince=" + last.hiddenCursor);
  assert.deepEqual(reveal.hidden, [state(0, false)]);
});
