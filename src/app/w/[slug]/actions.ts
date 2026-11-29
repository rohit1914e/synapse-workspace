"use server";

import { redirect, unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { PermissionError, requirePermission, requireWorkspace } from "@/lib/auth";
import { ActionError, type Actor } from "@/lib/errors";
import { notifyWorkspace, revokeConnections, syncCall } from "@/lib/sync-client";
import { recordActivity } from "@/lib/activity";
import { createDocument, deleteDocument, renameDocument } from "@/lib/documents";
import { createTask, deleteTask, moveTask, updateTask } from "@/lib/tasks";
import { createComment, deleteComment, setResolved } from "@/lib/comments";
import { changeRole, createInvitation, removeMember, revokeInvitation } from "@/lib/members";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import {
  commentSchema,
  documentSchema,
  idSchema,
  inviteSchema,
  taskCreateSchema,
  taskMoveSchema,
  taskUpdateSchema,
  titleSchema,
  versionNameSchema,
  workspaceSchema,
} from "@/lib/validation";

export type Result<T extends object = object> = ({ ok: true } & T) | { ok: false; message: string };

async function run<T extends object>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, ...(await fn()) };
  } catch (e) {
    unstable_rethrow(e);
    if (e instanceof ActionError || e instanceof PermissionError) return { ok: false, message: e.message };
    if (e instanceof z.ZodError) return { ok: false, message: e.issues[0]?.message ?? "Check the form and try again." };
    console.error(e);
    return { ok: false, message: "Something went wrong on the server. Nothing was changed." };
  }
}

const actorOf = (ctx: { user: { id: string; name: string }; workspace: { id: string } }): Actor => ({
  userId: ctx.user.id,
  userName: ctx.user.name,
  workspaceId: ctx.workspace.id,
});

/** Abuse-prone writes share a per-user budget. */
async function throttle(userId: string, bucket: string, limit: number, windowSeconds: number) {
  if (!(await rateLimit(`${bucket}:${userId}:${await clientIp()}`, limit, windowSeconds))) {
    throw new ActionError("You're doing that too often. Wait a minute and try again.");
  }
}

// ---------- Documents and boards ----------

export async function createDocumentAction(slug: string, input: { title: string; kind: "DOC" | "BOARD" }) {
  const result = await run(async () => {
    const ctx = await requirePermission(slug, "content.edit");
    const data = documentSchema.parse(input);
    await throttle(ctx.user.id, "doc-create", 60, 600);
    const doc = await createDocument(actorOf(ctx), data);
    await notifyWorkspace(ctx.workspace.id, "documents");
    return { id: doc.id };
  });
  if (result.ok) redirect(`/w/${slug}/d/${result.id}`);
  return result;
}

export async function renameDocumentAction(slug: string, documentId: string, title: string) {
  return run(async () => {
    const ctx = await requirePermission(slug, "content.edit");
    const doc = await renameDocument(actorOf(ctx), idSchema.parse(documentId), titleSchema.parse(title));
    await notifyWorkspace(ctx.workspace.id, "documents", doc.id);
    return { title: doc.title };
  });
}

export async function deleteDocumentAction(slug: string, documentId: string) {
  const result = await run(async () => {
    const ctx = await requirePermission(slug, "content.edit");
    const doc = await deleteDocument(actorOf(ctx), ctx.role, idSchema.parse(documentId));
    await revokeConnections({ documentId: doc.id });
    await notifyWorkspace(ctx.workspace.id, "documents");
    return {};
  });
  if (result.ok) redirect(`/w/${slug}/pages`);
  return result;
}

// ---------- Versions ----------

export async function saveVersionAction(slug: string, documentId: string, name: string) {
  return run(async () => {
    const ctx = await requirePermission(slug, "content.edit");
    const id = idSchema.parse(documentId);
    const versionName = versionNameSchema.parse(name);
    const doc = await db.document.findFirst({ where: { id, workspaceId: ctx.workspace.id } });
    if (!doc) throw new ActionError("That document no longer exists.", "not_found");
    await throttle(ctx.user.id, "version", 30, 600);
    const saved = await syncCall<{ id: string }>("/internal/versions", { documentId: doc.id, name: versionName, userId: ctx.user.id });
    await db.$transaction((tx) =>
      recordActivity(tx, actorOf(ctx), { verb: "version.saved", targetType: "version", targetId: saved.id, data: { name: versionName, title: doc.title } }),
    );
    await notifyWorkspace(ctx.workspace.id, "activity");
    return { id: saved.id };
  });
}

export async function restoreVersionAction(slug: string, documentId: string, versionId: string) {
  return run(async () => {
    const ctx = await requirePermission(slug, "content.edit");
    const doc = await db.document.findFirst({ where: { id: idSchema.parse(documentId), workspaceId: ctx.workspace.id } });
    if (!doc) throw new ActionError("That document no longer exists.", "not_found");
    const version = await db.documentVersion.findFirst({ where: { id: z.string().min(5).max(40).parse(versionId), documentId: doc.id } });
    if (!version) throw new ActionError("That version no longer exists.", "not_found");
    const label = version.name ?? "an autosave";
    await syncCall("/internal/restore", { documentId: doc.id, versionId: version.id, userId: ctx.user.id });
    await db.$transaction((tx) =>
      recordActivity(tx, actorOf(ctx), { verb: "version.restored", targetType: "version", targetId: version.id, data: { name: label, title: doc.title } }),
    );
    await notifyWorkspace(ctx.workspace.id, "activity");
    return {};
  });
}

// ---------- Comments ----------

export async function createCommentAction(slug: string, input: z.input<typeof commentSchema>) {
  return run(async () => {
    const ctx = await requirePermission(slug, "comments.write");
    const data = commentSchema.parse(input);
    await throttle(ctx.user.id, "comment", 60, 300);
    const { comment, mentioned } = await createComment(actorOf(ctx), data);
    await notifyWorkspace(ctx.workspace.id, "comments", data.documentId);
    return { id: comment.id, mentioned: mentioned.map((m) => m.name) };
  });
}

export async function resolveCommentAction(slug: string, commentId: string, resolved: boolean) {
  return run(async () => {
    const ctx = await requirePermission(slug, "comments.write");
    const c = await setResolved(actorOf(ctx), idSchema.parse(commentId), resolved);
    await notifyWorkspace(ctx.workspace.id, "comments", c.documentId);
    return {};
  });
}

export async function deleteCommentAction(slug: string, commentId: string) {
  return run(async () => {
    const ctx = await requirePermission(slug, "comments.write");
    const c = await deleteComment(actorOf(ctx), ctx.role, idSchema.parse(commentId));
    await notifyWorkspace(ctx.workspace.id, "comments", c.documentId);
    return {};
  });
}

// ---------- Tasks ----------

export async function createTaskAction(slug: string, input: z.input<typeof taskCreateSchema>) {
  return run(async () => {
    const ctx = await requirePermission(slug, "tasks.edit");
    await throttle(ctx.user.id, "task", 120, 600);
    const task = await createTask(actorOf(ctx), taskCreateSchema.parse(input));
    await notifyWorkspace(ctx.workspace.id, "tasks");
    return { id: task.id };
  });
}

export async function moveTaskAction(slug: string, input: z.input<typeof taskMoveSchema>) {
  return run(async () => {
    const ctx = await requirePermission(slug, "tasks.edit");
    const task = await moveTask(actorOf(ctx), taskMoveSchema.parse(input));
    await notifyWorkspace(ctx.workspace.id, "tasks");
    return { status: task.status };
  });
}

export async function updateTaskAction(slug: string, input: z.input<typeof taskUpdateSchema>) {
  return run(async () => {
    const ctx = await requirePermission(slug, "tasks.edit");
    const task = await updateTask(actorOf(ctx), taskUpdateSchema.parse(input));
    await notifyWorkspace(ctx.workspace.id, "tasks");
    return { version: task.version };
  });
}

export async function deleteTaskAction(slug: string, taskId: string) {
  return run(async () => {
    const ctx = await requirePermission(slug, "tasks.edit");
    await deleteTask(actorOf(ctx), idSchema.parse(taskId));
    await notifyWorkspace(ctx.workspace.id, "tasks");
    return {};
  });
}

// ---------- Notifications ----------

export async function markNotificationsReadAction(slug: string, ids: string[] | "all") {
  return run(async () => {
    const ctx = await requireWorkspace(slug);
    const where = { userId: ctx.user.id, workspaceId: ctx.workspace.id, readAt: null };
    await db.notification.updateMany({ where: ids === "all" ? where : { ...where, id: { in: z.array(idSchema).max(200).parse(ids) } }, data: { readAt: new Date() } });
    return {};
  });
}

// ---------- Members and invitations ----------

export async function createInvitationAction(slug: string, input: z.input<typeof inviteSchema>) {
  return run(async () => {
    const ctx = await requirePermission(slug, "members.manage");
    await throttle(ctx.user.id, "invite", 30, 3600);
    const { invitation, token } = await createInvitation(actorOf(ctx), inviteSchema.parse(input));
    const base = process.env.APP_URL ?? "http://localhost:3160";
    return { id: invitation.id, url: `${base}/invite/${token}` };
  });
}

export async function revokeInvitationAction(slug: string, invitationId: string) {
  return run(async () => {
    const ctx = await requirePermission(slug, "members.manage");
    await revokeInvitation(actorOf(ctx), idSchema.parse(invitationId));
    return {};
  });
}

export async function changeRoleAction(slug: string, userId: string, role: "OWNER" | "EDITOR" | "VIEWER") {
  return run(async () => {
    const ctx = await requirePermission(slug, "members.manage");
    await changeRole(actorOf(ctx), idSchema.parse(userId), z.enum(["OWNER", "EDITOR", "VIEWER"]).parse(role));
    // Their open documents reconnect and get the new access level from the sync server.
    await revokeConnections({ workspaceId: ctx.workspace.id, userId });
    await notifyWorkspace(ctx.workspace.id, "members");
    return {};
  });
}

export async function removeMemberAction(slug: string, userId: string) {
  return run(async () => {
    const ctx = await requireWorkspace(slug);
    const target = idSchema.parse(userId);
    // Anyone may leave; only owners may remove someone else.
    if (target !== ctx.user.id) await requirePermission(slug, "members.manage");
    await removeMember(actorOf(ctx), target);
    await revokeConnections({ workspaceId: ctx.workspace.id, userId: target });
    await notifyWorkspace(ctx.workspace.id, "members");
    return { left: target === ctx.user.id };
  });
}

// ---------- Workspace ----------

export async function renameWorkspaceAction(slug: string, name: string) {
  return run(async () => {
    const ctx = await requirePermission(slug, "workspace.manage");
    const parsed = workspaceSchema.shape.name.parse(name);
    await db.$transaction(async (tx) => {
      await tx.workspace.update({ where: { id: ctx.workspace.id }, data: { name: parsed } });
      await recordActivity(tx, actorOf(ctx), { verb: "workspace.renamed", targetType: "workspace", targetId: ctx.workspace.id, data: { name: parsed } });
    });
    await notifyWorkspace(ctx.workspace.id, "workspace");
    return {};
  });
}

export async function deleteWorkspaceAction(slug: string, confirmSlug: string) {
  const result = await run(async () => {
    const ctx = await requirePermission(slug, "workspace.manage");
    if (confirmSlug !== ctx.workspace.slug) throw new ActionError(`Type ${ctx.workspace.slug} to confirm.`);
    await revokeConnections({ workspaceId: ctx.workspace.id });
    await db.workspace.delete({ where: { id: ctx.workspace.id } });
    return {};
  });
  if (result.ok) redirect("/w");
  return result;
}
