import { db } from "@/lib/db";
import { recordActivity } from "@/lib/activity";
import { ActionError, type Actor } from "@/lib/errors";
import type { DocumentKind, Role } from "@/generated/prisma/enums";

export async function createDocument(actor: Actor, input: { title: string; kind: DocumentKind }) {
  return db.$transaction(async (tx) => {
    const doc = await tx.document.create({ data: { workspaceId: actor.workspaceId, kind: input.kind, title: input.title, createdById: actor.userId } });
    await recordActivity(tx, actor, { verb: "document.created", targetType: "document", targetId: doc.id, data: { title: doc.title, kind: doc.kind } });
    return doc;
  });
}

export async function renameDocument(actor: Actor, documentId: string, title: string) {
  return db.$transaction(async (tx) => {
    const res = await tx.document.updateMany({ where: { id: documentId, workspaceId: actor.workspaceId }, data: { title, updatedAt: new Date() } });
    if (res.count === 0) throw new ActionError("That document no longer exists.", "not_found");
    const doc = await tx.document.findUniqueOrThrow({ where: { id: documentId } });
    await recordActivity(tx, actor, { verb: "document.renamed", targetType: "document", targetId: doc.id, data: { title, kind: doc.kind } });
    return doc;
  });
}

/** Owners can delete anything; editors only what they created. */
export async function deleteDocument(actor: Actor, role: Role, documentId: string) {
  return db.$transaction(async (tx) => {
    const doc = await tx.document.findFirst({ where: { id: documentId, workspaceId: actor.workspaceId } });
    if (!doc) throw new ActionError("That document no longer exists.", "not_found");
    if (role !== "OWNER" && doc.createdById !== actor.userId) throw new ActionError("Only its creator or an owner can delete this.", "forbidden");
    await tx.document.delete({ where: { id: doc.id } });
    await recordActivity(tx, actor, { verb: "document.deleted", targetType: "document", targetId: doc.id, data: { title: doc.title, kind: doc.kind } });
    return doc;
  });
}
