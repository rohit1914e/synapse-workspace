import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createTask, moveTask, updateTask } from "@/lib/tasks";
import { createComment } from "@/lib/comments";
import { acceptInvitation, changeRole, createInvitation, removeMember } from "@/lib/members";
import { createWorkspace } from "@/lib/workspaces";
import { deleteDocument } from "@/lib/documents";
import { ActionError } from "@/lib/errors";
import { makeDocument, makeUser, makeWorkspace, resetDb } from "./helpers";

beforeEach(resetDb);

const actorOf = (u: { id: string; name: string }, workspaceId: string) => ({ userId: u.id, userName: u.name, workspaceId });

describe("tasks", () => {
  it("numbers concurrent creates uniquely", async () => {
    const { workspace, users } = await makeWorkspace();
    const actor = actorOf(users[0], workspace.id);
    const tasks = await Promise.all(Array.from({ length: 10 }, (_, i) => createTask(actor, { title: `T${i}`, status: "TODO" })));
    expect(new Set(tasks.map((t) => t.number)).size).toBe(10);
    expect(Math.max(...tasks.map((t) => t.number))).toBe(10);
  });

  it("moves between columns and keeps the requested order", async () => {
    const { workspace, users } = await makeWorkspace();
    const actor = actorOf(users[0], workspace.id);
    const [a, b, c] = [await createTask(actor, { title: "A", status: "TODO" }), await createTask(actor, { title: "B", status: "TODO" }), await createTask(actor, { title: "C", status: "IN_PROGRESS" })];
    await moveTask(actor, { taskId: a.id, status: "IN_PROGRESS", afterId: null });
    await moveTask(actor, { taskId: b.id, status: "IN_PROGRESS", afterId: a.id });
    const col = await db.task.findMany({ where: { workspaceId: workspace.id, status: "IN_PROGRESS" }, orderBy: [{ position: "asc" }, { id: "asc" }] });
    expect(col.map((t) => t.title)).toEqual(["A", "B", "C"]);
    const moved = await db.activity.findMany({ where: { workspaceId: workspace.id, verb: "task.moved" } });
    expect(moved).toHaveLength(2);
    expect(c.status).toBe("IN_PROGRESS");
  });

  it("renumbers a column when positions get too close to split", async () => {
    const { workspace, users } = await makeWorkspace();
    const actor = actorOf(users[0], workspace.id);
    const top = await createTask(actor, { title: "top", status: "TODO" });
    const bottom = await createTask(actor, { title: "bottom", status: "TODO" });
    await db.task.update({ where: { id: bottom.id }, data: { position: top.position + 1e-12 } });
    const mid = await createTask(actor, { title: "mid", status: "DONE" });
    await moveTask(actor, { taskId: mid.id, status: "TODO", afterId: top.id });
    const col = await db.task.findMany({ where: { workspaceId: workspace.id, status: "TODO" }, orderBy: { position: "asc" } });
    expect(col.map((t) => t.title)).toEqual(["top", "mid", "bottom"]);
  });

  it("rejects a stale edit instead of overwriting a concurrent one", async () => {
    const { workspace, users } = await makeWorkspace([{ role: "OWNER" }, { role: "EDITOR" }]);
    const t = await createTask(actorOf(users[0], workspace.id), { title: "Draft", status: "TODO" });
    const base = { taskId: t.id, version: t.version, description: "", assigneeId: null, dueDate: null, status: "TODO" as const, documentIds: [] };
    const results = await Promise.allSettled([
      updateTask(actorOf(users[0], workspace.id), { ...base, title: "Owner's title" }),
      updateTask(actorOf(users[1], workspace.id), { ...base, title: "Editor's title" }),
    ]);
    const ok = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect((failed[0].reason as ActionError).code).toBe("conflict");
    const saved = await db.task.findUniqueOrThrow({ where: { id: t.id } });
    expect(saved.version).toBe(2);
  });

  it("only assigns members and links documents of the same workspace, and notifies the assignee", async () => {
    const { workspace, users } = await makeWorkspace([{ role: "OWNER" }, { role: "EDITOR" }]);
    const other = await makeWorkspace();
    const foreignDoc = await makeDocument(other.workspace.id, other.users[0].id);
    const doc = await makeDocument(workspace.id, users[0].id);
    const actor = actorOf(users[0], workspace.id);
    const t = await createTask(actor, { title: "Ship", status: "TODO" });
    const base = { taskId: t.id, version: 1, title: "Ship", description: "", dueDate: "2026-12-05", status: "TODO" as const };
    await expect(updateTask(actor, { ...base, assigneeId: other.users[0].id, documentIds: [] })).rejects.toThrow(/someone in this workspace/);
    await expect(updateTask(actor, { ...base, assigneeId: null, documentIds: [foreignDoc.id] })).rejects.toThrow(/this workspace/);
    await updateTask(actor, { ...base, assigneeId: users[1].id, documentIds: [doc.id] });
    const n = await db.notification.findMany({ where: { userId: users[1].id } });
    expect(n).toHaveLength(1);
    expect(n[0]).toMatchObject({ type: "ASSIGNED", taskId: t.id });
    expect(await db.taskDocument.count({ where: { taskId: t.id } })).toBe(1);
    const saved = await db.task.findUniqueOrThrow({ where: { id: t.id } });
    expect(saved.dueDate!.toISOString().slice(0, 10)).toBe("2026-12-05");
  });

  it("can't move another workspace's task", async () => {
    const a = await makeWorkspace();
    const b = await makeWorkspace();
    const t = await createTask(actorOf(a.users[0], a.workspace.id), { title: "Mine", status: "TODO" });
    await expect(moveTask(actorOf(b.users[0], b.workspace.id), { taskId: t.id, status: "DONE", afterId: null })).rejects.toThrow(/no longer exists/);
  });
});

describe("comments and mentions", () => {
  it("notifies mentioned members only, and never the author or outsiders", async () => {
    const { workspace, users } = await makeWorkspace([
      { role: "OWNER", name: "Asha Rao" },
      { role: "EDITOR", name: "Ben Okafor" },
      { role: "VIEWER", name: "Chen Li" },
    ]);
    const outsider = await makeUser("Dana Out");
    const doc = await makeDocument(workspace.id, users[0].id);
    const { mentioned } = await createComment(actorOf(users[0], workspace.id), {
      documentId: doc.id,
      body: "@Ben Okafor can you check this? cc @Asha Rao @Dana Out",
      mentions: [users[1].id, users[0].id, outsider.id, users[2].id],
    });
    // Chen was picked but their @name was removed from the text; Asha is the author; Dana is an outsider.
    expect(mentioned.map((m) => m.name)).toEqual(["Ben Okafor"]);
    const notes = await db.notification.findMany();
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ userId: users[1].id, type: "MENTION", documentId: doc.id, actorName: "Asha Rao" });
  });

  it("rejects comments on another workspace's document and replies to foreign threads", async () => {
    const a = await makeWorkspace();
    const b = await makeWorkspace();
    const doc = await makeDocument(a.workspace.id, a.users[0].id);
    await expect(createComment(actorOf(b.users[0], b.workspace.id), { documentId: doc.id, body: "hi", mentions: [] })).rejects.toThrow(/no longer exists/);
    const own = await makeDocument(b.workspace.id, b.users[0].id);
    const { comment } = await createComment(actorOf(a.users[0], a.workspace.id), { documentId: doc.id, body: "root", mentions: [] });
    await expect(createComment(actorOf(b.users[0], b.workspace.id), { documentId: own.id, body: "reply", parentId: comment.id, mentions: [] })).rejects.toThrow(/thread/);
  });
});

describe("invitations and roles", () => {
  it("a link is single-use even when two people accept at the same time", async () => {
    const { workspace, users } = await makeWorkspace();
    const { token } = await createInvitation(actorOf(users[0], workspace.id), { role: "EDITOR" });
    const [x, y] = [await makeUser("X"), await makeUser("Y")];
    const results = await Promise.allSettled([acceptInvitation(x, token), acceptInvitation(y, token)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.membership.count({ where: { workspaceId: workspace.id } })).toBe(2);
    const z = await makeUser("Z");
    await expect(acceptInvitation(z, token)).rejects.toThrow(/no longer valid/);
  });

  it("honours the email lock, expiry and revocation", async () => {
    const { workspace, users } = await makeWorkspace();
    const actor = actorOf(users[0], workspace.id);
    const person = await makeUser("P");
    const locked = await createInvitation(actor, { role: "VIEWER", email: "someone@else.test" });
    await expect(acceptInvitation(person, locked.token)).rejects.toThrow(/is for someone@else.test/);
    const expired = await createInvitation(actor, { role: "VIEWER" });
    await db.invitation.update({ where: { id: expired.invitation.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expect(acceptInvitation(person, expired.token)).rejects.toThrow(/no longer valid/);
    await expect(acceptInvitation(person, "x".repeat(43))).rejects.toThrow(/no longer valid/);
    const ok = await createInvitation(actor, { role: "VIEWER" });
    const res = await acceptInvitation(person, ok.token);
    expect(res.alreadyMember).toBe(false);
    expect((await db.membership.findFirstOrThrow({ where: { userId: person.id } })).role).toBe("VIEWER");
    expect(await db.invitation.findUniqueOrThrow({ where: { id: ok.invitation.id } })).toMatchObject({ acceptedById: person.id });
  });

  it("never leaves a workspace without an owner", async () => {
    const { workspace, users } = await makeWorkspace([{ role: "OWNER" }, { role: "OWNER" }]);
    const results = await Promise.allSettled([
      changeRole(actorOf(users[0], workspace.id), users[1].id, "EDITOR"),
      changeRole(actorOf(users[1], workspace.id), users[0].id, "EDITOR"),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.membership.count({ where: { workspaceId: workspace.id, role: "OWNER" } })).toBe(1);
    const owner = await db.membership.findFirstOrThrow({ where: { workspaceId: workspace.id, role: "OWNER" } });
    await expect(removeMember(actorOf(users[0], workspace.id), owner.userId)).rejects.toThrow(/at least one owner/);
  });
});

describe("activity feed", () => {
  it("is append-only but goes away with its workspace", async () => {
    const user = await makeUser("Owner");
    const ws = await createWorkspace(user, { name: "Feed", slug: "feed-test" });
    const row = await db.activity.findFirstOrThrow({ where: { workspaceId: ws.id } });
    await expect(db.activity.update({ where: { id: row.id }, data: { verb: "forged" } })).rejects.toThrow();
    await expect(db.activity.delete({ where: { id: row.id } })).rejects.toThrow();
    await expect(db.$executeRawUnsafe(`DELETE FROM "Activity"`)).rejects.toThrow(/append-only/);
    await db.workspace.delete({ where: { id: ws.id } });
    expect(await db.activity.count({ where: { workspaceId: ws.id } })).toBe(0);
  });

  it("rejects a duplicate workspace address", async () => {
    const user = await makeUser("Owner");
    await createWorkspace(user, { name: "One", slug: "same-slug" });
    await expect(createWorkspace(user, { name: "Two", slug: "same-slug" })).rejects.toThrow(/taken/);
  });

  it("only lets owners or creators delete documents", async () => {
    const { workspace, users } = await makeWorkspace([{ role: "OWNER" }, { role: "EDITOR" }]);
    const doc = await makeDocument(workspace.id, users[0].id);
    await expect(deleteDocument(actorOf(users[1], workspace.id), "EDITOR", doc.id)).rejects.toThrow(/creator or an owner/);
    await deleteDocument(actorOf(users[0], workspace.id), "OWNER", doc.id);
    expect(await db.document.count()).toBe(0);
    expect(await db.activity.count({ where: { verb: "document.deleted" } })).toBe(1);
  });
});
