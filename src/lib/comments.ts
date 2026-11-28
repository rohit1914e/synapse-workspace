import { db } from "@/lib/db";
import { recordActivity } from "@/lib/activity";
import { ActionError, type Actor } from "@/lib/errors";
import { resolveMentions } from "@/lib/mentions";
import type { z } from "zod";
import type { commentSchema } from "@/lib/validation";
import type { Role } from "@/generated/prisma/enums";

/** Posts a comment (or a reply) and notifies everyone it @mentions. */
export async function createComment(actor: Actor, input: Omit<z.output<typeof commentSchema>, "quote"> & { quote?: string }) {
  return db.$transaction(async (tx) => {
    const doc = await tx.document.findFirst({ where: { id: input.documentId, workspaceId: actor.workspaceId }, select: { id: true, title: true, kind: true } });
    if (!doc) throw new ActionError("That document no longer exists.", "not_found");
    if (input.parentId) {
      const parent = await tx.comment.findFirst({ where: { id: input.parentId, documentId: doc.id, parentId: null } });
      if (!parent) throw new ActionError("That thread no longer exists.", "not_found");
    }
    const members = await tx.membership.findMany({ where: { workspaceId: actor.workspaceId }, select: { user: { select: { id: true, name: true } } } });
    const mentioned = resolveMentions(input.body, input.mentions, members.map((m) => m.user), actor.userId);
    const comment = await tx.comment.create({
      data: {
        documentId: doc.id,
        authorId: actor.userId,
        parentId: input.parentId ?? null,
        body: input.body,
        quote: input.parentId ? null : (input.quote ?? null),
        mentions: { create: mentioned.map((m) => ({ userId: m.id })) },
      },
    });
    if (mentioned.length) {
      await tx.notification.createMany({
        data: mentioned.map((m) => ({
          userId: m.id,
          workspaceId: actor.workspaceId,
          type: "MENTION" as const,
          actorId: actor.userId,
          actorName: actor.userName,
          documentId: doc.id,
          commentId: comment.id,
          title: doc.title,
          excerpt: input.body.slice(0, 160),
        })),
      });
    }
    await recordActivity(tx, actor, { verb: "comment.created", targetType: "document", targetId: doc.id, data: { title: doc.title, kind: doc.kind } });
    return { comment, mentioned };
  });
}

export async function setResolved(actor: Actor, commentId: string, resolved: boolean) {
  return db.$transaction(async (tx) => {
    const comment = await tx.comment.findFirst({ where: { id: commentId, parentId: null, document: { workspaceId: actor.workspaceId } }, include: { document: true } });
    if (!comment) throw new ActionError("That comment no longer exists.", "not_found");
    await tx.comment.update({ where: { id: comment.id }, data: resolved ? { resolvedAt: new Date(), resolvedById: actor.userId } : { resolvedAt: null, resolvedById: null } });
    if (resolved) await recordActivity(tx, actor, { verb: "comment.resolved", targetType: "document", targetId: comment.documentId, data: { title: comment.document.title } });
    return comment;
  });
}

/** Authors can delete their own comments; owners can delete any. */
export async function deleteComment(actor: Actor, role: Role, commentId: string) {
  const comment = await db.comment.findFirst({ where: { id: commentId, document: { workspaceId: actor.workspaceId } } });
  if (!comment) throw new ActionError("That comment no longer exists.", "not_found");
  if (comment.authorId !== actor.userId && role !== "OWNER") throw new ActionError("Only the author or an owner can delete this comment.", "forbidden");
  await db.comment.delete({ where: { id: comment.id } });
  return comment;
}
