import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { db } from "@/lib/db";
import { channelName, clientToken, docName, internalToken } from "@/lib/sync-token";
import { DOC_FIELD, addShape, docPlainText, readShapes, shapesMap } from "@/lib/yjs-content";
import { connect, docClient, makeDocument, makeWorkspace, resetDb, sleep, startSync, synced, waitFor } from "./helpers";

type Started = Awaited<ReturnType<typeof startSync>>;
let s: Started;
const open: { provider: { destroy(): void } }[] = [];
const track = <T extends { provider: { destroy(): void } }>(c: T) => (open.push(c), c);

beforeAll(async () => {
  s = await startSync();
});
afterAll(async () => {
  await s.sync.stop();
});
beforeEach(resetDb);
afterEach(() => {
  for (const c of open.splice(0)) c.provider.destroy();
});

/** Inserts a paragraph with text at the given block index. */
function typeParagraph(doc: Y.Doc, text: string, at?: number) {
  const frag = doc.getXmlFragment(DOC_FIELD);
  const p = new Y.XmlElement("paragraph");
  p.insert(0, [new Y.XmlText(text)]);
  frag.insert(at ?? frag.length, [p]);
}

describe("concurrent editing through the sync server", () => {
  it("two clients editing the same document at the same time converge to identical state", async () => {
    const { workspace, users } = await makeWorkspace([{ role: "OWNER" }, { role: "EDITOR" }]);
    const document = await makeDocument(workspace.id, users[0].id);
    const a = track(docClient(s.url, document.id, users[0].id, workspace.id));
    const b = track(docClient(s.url, document.id, users[1].id, workspace.id));
    await Promise.all([synced(a.provider), synced(b.provider)]);

    // Both start from the same paragraph...
    typeParagraph(a.doc, "Shared line");
    await waitFor(() => docPlainText(b.doc) === "Shared line", 8000, "first paragraph on b");
    const textA = (a.doc.getXmlFragment(DOC_FIELD).get(0) as Y.XmlElement).get(0) as Y.XmlText;
    const textB = (b.doc.getXmlFragment(DOC_FIELD).get(0) as Y.XmlElement).get(0) as Y.XmlText;

    // ...then edit the same text and the same fragment in one tick, before either sees the other.
    for (let i = 0; i < 25; i++) {
      textA.insert(0, "a");
      textB.insert(textB.length, "b");
      if (i % 5 === 0) {
        typeParagraph(a.doc, `from A ${i}`);
        typeParagraph(b.doc, `from B ${i}`, 0);
      }
    }
    textA.delete(textA.length - 3, 3);

    await waitFor(() => Buffer.from(Y.encodeStateVector(a.doc)).equals(Buffer.from(Y.encodeStateVector(b.doc))), 10000, "state vectors to match");
    const finalA = docPlainText(a.doc);
    expect(finalA).toBe(docPlainText(b.doc));
    expect(a.doc.getXmlFragment(DOC_FIELD).toString()).toBe(b.doc.getXmlFragment(DOC_FIELD).toString());
    // Nothing was lost: every insert from both sides is present.
    expect(finalA.match(/a/g)!.length).toBeGreaterThanOrEqual(25);
    expect(finalA).toContain("b".repeat(25).slice(0, 22));
    for (let i = 0; i < 25; i += 5) {
      expect(finalA).toContain(`from A ${i}`);
      expect(finalA).toContain(`from B ${i}`);
    }

    // And the server persisted the same state: a third client that connects later gets it from PostgreSQL.
    await sleep(400);
    a.provider.destroy();
    b.provider.destroy();
    await waitFor(() => s.sync.server.hocuspocus.getDocumentsCount() === 0, 8000, "unload");
    const row = await db.documentState.findUniqueOrThrow({ where: { documentId: document.id } });
    const fromDb = new Y.Doc();
    Y.applyUpdate(fromDb, new Uint8Array(row.state));
    expect(docPlainText(fromDb)).toBe(finalA);
    const c = track(docClient(s.url, document.id, users[1].id, workspace.id));
    await synced(c.provider);
    expect(docPlainText(c.doc)).toBe(finalA);
  });

  it("merges concurrent changes to different properties of the same whiteboard shape", async () => {
    const { workspace, users } = await makeWorkspace([{ role: "OWNER" }, { role: "EDITOR" }]);
    const board = await makeDocument(workspace.id, users[0].id, "BOARD");
    const a = track(docClient(s.url, board.id, users[0].id, workspace.id));
    const b = track(docClient(s.url, board.id, users[1].id, workspace.id));
    await Promise.all([synced(a.provider), synced(b.provider)]);
    addShape(a.doc, { id: "s1", type: "sticky", x: 0, y: 0, w: 160, h: 120, color: "#ffc46b", text: "Idea", z: 1 });
    await waitFor(() => readShapes(b.doc).length === 1);
    // A drags while B recolours and retypes, at the same moment.
    a.doc.transact(() => {
      shapesMap(a.doc).get("s1")!.set("x", 300);
      shapesMap(a.doc).get("s1")!.set("y", 120);
    });
    b.doc.transact(() => {
      shapesMap(b.doc).get("s1")!.set("color", "#7fe0b2");
      shapesMap(b.doc).get("s1")!.set("text", "Better idea");
    });
    await waitFor(() => readShapes(a.doc)[0]?.color === "#7fe0b2" && readShapes(b.doc)[0]?.x === 300);
    expect(readShapes(a.doc)).toEqual(readShapes(b.doc));
    expect(readShapes(a.doc)[0]).toMatchObject({ x: 300, y: 120, color: "#7fe0b2", text: "Better idea" });
  });

  it("rejects a viewer's writes on the server while the viewer still receives live edits", async () => {
    const { workspace, users } = await makeWorkspace([{ role: "OWNER" }, { role: "VIEWER" }]);
    const document = await makeDocument(workspace.id, users[0].id);
    const owner = track(docClient(s.url, document.id, users[0].id, workspace.id));
    const viewer = track(docClient(s.url, document.id, users[1].id, workspace.id));
    await Promise.all([synced(owner.provider), synced(viewer.provider)]);

    typeParagraph(owner.doc, "Owner wrote this");
    await waitFor(() => docPlainText(viewer.doc) === "Owner wrote this", 8000, "viewer receives");

    // A modified client bypasses the read-only UI and sends an update anyway.
    typeParagraph(viewer.doc, "Viewer tampering");
    await sleep(800);
    expect(docPlainText(owner.doc)).toBe("Owner wrote this");
    const serverDoc = s.sync.server.hocuspocus.documents.get(docName(document.id))!;
    expect(docPlainText(serverDoc)).toBe("Owner wrote this");
    // The rejected change never reaches the database either.
    await sleep(400);
    const logged = await db.documentUpdate.findMany({ where: { documentId: document.id } });
    const state = await db.documentState.findUnique({ where: { documentId: document.id } });
    const merged = new Y.Doc();
    for (const u of [...(state ? [state.state] : []), ...logged.map((l) => l.update)]) Y.applyUpdate(merged, new Uint8Array(u));
    expect(docPlainText(merged)).not.toContain("Viewer tampering");
  });

  it("refuses bad, expired, foreign and non-member tokens", async () => {
    const { workspace, users } = await makeWorkspace([{ role: "OWNER" }]);
    const other = await makeWorkspace([{ role: "OWNER" }]);
    const document = await makeDocument(workspace.id, users[0].id);
    const name = docName(document.id);

    const cases = [
      // garbage
      connect(s.url, name, users[0].id, workspace.id, "not-a-token"),
      // expired
      connect(s.url, name, users[0].id, workspace.id, clientToken(users[0].id, name, workspace.id, undefined, Date.now() - 120_000)),
      // token for a different document
      connect(s.url, name, users[0].id, workspace.id, clientToken(users[0].id, docName("cxxxxxxxxxxxxxxxxxxxxxxxx"), workspace.id)),
      // a real user of another workspace claiming this one
      connect(s.url, name, other.users[0].id, workspace.id),
      // a member of the other workspace pointing the doc at their own workspace
      connect(s.url, name, other.users[0].id, other.workspace.id),
    ].map(track);
    await waitFor(() => cases.every((c) => c.events.authFailed.length > 0), 8000, "all rejected");
    for (const c of cases) expect(c.provider.isSynced).toBe(false);
  });

  it("re-checks the role on reconnect: a demoted editor becomes read-only once access is revoked", async () => {
    const { workspace, users } = await makeWorkspace([{ role: "OWNER" }, { role: "EDITOR" }]);
    const document = await makeDocument(workspace.id, users[0].id);
    const owner = track(docClient(s.url, document.id, users[0].id, workspace.id));
    const editor = track(docClient(s.url, document.id, users[1].id, workspace.id));
    await Promise.all([synced(owner.provider), synced(editor.provider)]);
    typeParagraph(editor.doc, "Before demotion");
    await waitFor(() => docPlainText(owner.doc) === "Before demotion");

    await db.membership.update({ where: { userId_workspaceId: { userId: users[1].id, workspaceId: workspace.id } }, data: { role: "VIEWER" } });
    const res = await fetch(`${s.http}/internal/revoke`, {
      method: "POST",
      headers: { authorization: `Bearer ${internalToken()}`, "content-type": "application/json" },
      body: JSON.stringify({ workspaceId: workspace.id, userId: users[1].id }),
    });
    expect(await res.json()).toEqual({ closed: 1 });
    // The provider reconnects with a fresh token and is now a viewer.
    await waitFor(() => !editor.provider.isSynced, 5000, "disconnect").catch(() => undefined);
    await synced(editor.provider);
    typeParagraph(editor.doc, "After demotion");
    await sleep(800);
    expect(docPlainText(owner.doc)).toBe("Before demotion");
  });

  it("asserts presence identity on the server and lets viewers share their cursor", async () => {
    const { workspace, users } = await makeWorkspace([{ role: "OWNER", name: "Asha Rao" }, { role: "VIEWER", name: "Vikram" }]);
    const document = await makeDocument(workspace.id, users[0].id);
    const owner = track(docClient(s.url, document.id, users[0].id, workspace.id));
    const viewer = track(docClient(s.url, document.id, users[1].id, workspace.id));
    await Promise.all([synced(owner.provider), synced(viewer.provider)]);
    // The viewer pretends to be the owner.
    viewer.provider.setAwarenessField("user", { id: users[0].id, name: "Asha Rao", color: "#000" });
    viewer.provider.setAwarenessField("cursor", { x: 10, y: 20 });
    const remote = () => Array.from(owner.provider.awareness!.getStates().entries()).find(([id]) => id === viewer.doc.clientID)?.[1];
    await waitFor(() => remote()?.cursor?.x === 10, 8000, "cursor");
    expect(remote()!.user).toMatchObject({ id: users[1].id, name: "Vikram", role: "VIEWER" });
  });
});

describe("internal endpoints", () => {
  const call = (path: string, body: unknown, token = internalToken()) =>
    fetch(`${s.http}${path}`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) });

  it("require an internal token (a client token is not enough)", async () => {
    const { workspace, users } = await makeWorkspace();
    const document = await makeDocument(workspace.id, users[0].id);
    expect((await call("/internal/versions", { documentId: document.id }, "nope")).status).toBe(401);
    expect((await call("/internal/versions", { documentId: document.id }, clientToken(users[0].id, docName(document.id), workspace.id))).status).toBe(401);
    expect((await fetch(`${s.http}/health`)).status).toBe(200);
  });

  it("saves a named version and restores it as a live change every client merges", async () => {
    const { workspace, users } = await makeWorkspace([{ role: "OWNER" }, { role: "EDITOR" }]);
    const document = await makeDocument(workspace.id, users[0].id);
    const a = track(docClient(s.url, document.id, users[0].id, workspace.id));
    const b = track(docClient(s.url, document.id, users[1].id, workspace.id));
    await Promise.all([synced(a.provider), synced(b.provider)]);
    typeParagraph(a.doc, "Version one");
    await waitFor(() => docPlainText(b.doc) === "Version one");

    const saved = await (await call("/internal/versions", { documentId: document.id, name: "First draft", userId: users[0].id })).json();
    const version = await db.documentVersion.findUniqueOrThrow({ where: { id: saved.id } });
    expect(version).toMatchObject({ kind: "MANUAL", name: "First draft", createdById: users[0].id });

    typeParagraph(b.doc, "Added later");
    await waitFor(() => docPlainText(a.doc) === "Version one\nAdded later");
    const restored = await (await call("/internal/restore", { documentId: document.id, versionId: saved.id, userId: users[1].id })).json();
    await waitFor(() => docPlainText(a.doc) === "Version one" && docPlainText(b.doc) === "Version one", 8000, "restore reaches clients");
    // The replaced content was kept as a backup version.
    const backup = await db.documentVersion.findUniqueOrThrow({ where: { id: restored.backupId } });
    expect(backup.kind).toBe("BACKUP");
    const backupDoc = new Y.Doc();
    Y.applyUpdate(backupDoc, new Uint8Array(backup.state));
    expect(docPlainText(backupDoc)).toBe("Version one\nAdded later");
    // Editing keeps working after the restore.
    typeParagraph(b.doc, "After restore");
    await waitFor(() => docPlainText(a.doc) === "Version one\nAfter restore");
  });

  it("refuses to restore another document's version", async () => {
    const { workspace, users } = await makeWorkspace();
    const d1 = await makeDocument(workspace.id, users[0].id);
    const d2 = await makeDocument(workspace.id, users[0].id);
    const saved = await (await call("/internal/versions", { documentId: d1.id })).json();
    expect((await call("/internal/restore", { documentId: d2.id, versionId: saved.id })).status).toBe(404);
  });

  it("broadcasts workspace events to the channel", async () => {
    const { workspace, users } = await makeWorkspace([{ role: "VIEWER" }]);
    const ch = track(connect(s.url, channelName(workspace.id), users[0].id, workspace.id));
    const got: string[] = [];
    ch.provider.on("stateless", ({ payload }: { payload: string }) => got.push(payload));
    await synced(ch.provider);
    await call("/internal/broadcast", { workspaceId: workspace.id, topic: "tasks" });
    await waitFor(() => got.length > 0);
    expect(JSON.parse(got[0])).toMatchObject({ topic: "tasks" });
  });
});

describe("persistence", () => {
  it("logs every update before compaction and survives a server restart", async () => {
    const { workspace, users } = await makeWorkspace();
    const document = await makeDocument(workspace.id, users[0].id);
    // A server with a long debounce: only the update log can have the edit when it stops.
    const slow = await startSync({ debounce: 60_000, maxDebounce: 120_000 });
    const a = track(docClient(slow.url, document.id, users[0].id, workspace.id));
    await synced(a.provider);
    typeParagraph(a.doc, "Durable before compaction");
    await waitFor(() => false, 300).catch(() => undefined);
    const rows = await db.documentUpdate.count({ where: { documentId: document.id } });
    expect(rows).toBeGreaterThan(0);
    expect(await db.documentState.findUnique({ where: { documentId: document.id } })).toBeNull();

    // Load from the log alone on another server instance.
    const c = track(docClient(s.url, document.id, users[0].id, workspace.id));
    await synced(c.provider);
    expect(docPlainText(c.doc)).toBe("Durable before compaction");
    a.provider.destroy();
    await slow.sync.stop();
  });

  it("compaction folds the log into the state", async () => {
    const { workspace, users } = await makeWorkspace();
    const document = await makeDocument(workspace.id, users[0].id);
    const a = track(docClient(s.url, document.id, users[0].id, workspace.id));
    await synced(a.provider);
    for (let i = 0; i < 5; i++) typeParagraph(a.doc, `line ${i}`);
    await waitFor(() => false, 1500).catch(() => undefined);
    const state = await db.documentState.findUniqueOrThrow({ where: { documentId: document.id } });
    expect(await db.documentUpdate.count({ where: { documentId: document.id } })).toBe(0);
    const d = new Y.Doc();
    Y.applyUpdate(d, new Uint8Array(state.state));
    expect(docPlainText(d)).toBe("line 0\nline 1\nline 2\nline 3\nline 4");
    // The edit is in the activity feed once, not once per keystroke.
    const edited = await db.activity.findMany({ where: { targetId: document.id, verb: "document.edited" } });
    expect(edited).toHaveLength(1);
  });

  it("takes an automatic version when content changed and the interval passed", async () => {
    const { workspace, users } = await makeWorkspace();
    const document = await makeDocument(workspace.id, users[0].id);
    const auto = await startSync({ autoVersionMs: 0 });
    const a = track(docClient(auto.url, document.id, users[0].id, workspace.id));
    await synced(a.provider);
    typeParagraph(a.doc, "autosaved");
    await waitFor(() => false, 1500).catch(() => undefined);
    const versions = await db.documentVersion.findMany({ where: { documentId: document.id } });
    expect(versions.map((v) => v.kind)).toEqual(["AUTO"]);
    a.provider.destroy();
    await auto.sync.stop();
  });
});
