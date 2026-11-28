import { db } from "@/lib/db";
import { recordActivity } from "@/lib/activity";
import { ActionError, type Actor } from "@/lib/errors";
import { hashToken, newToken } from "@/lib/tokens";
import type { Role } from "@/generated/prisma/enums";

export const INVITE_DAYS = 7;

/** Creates a single-use join link. The token is returned once; only its hash is stored. */
export async function createInvitation(actor: Actor, input: { role: Role; email?: string }) {
  if (input.role === "OWNER") throw new ActionError("Invite people as editors or viewers; promote them afterwards.");
  const token = newToken();
  const invitation = await db.$transaction(async (tx) => {
    const inv = await tx.invitation.create({
      data: {
        workspaceId: actor.workspaceId,
        role: input.role,
        email: input.email ?? null,
        tokenHash: hashToken(token),
        createdById: actor.userId,
        expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000),
      },
    });
    await recordActivity(tx, actor, { verb: "invitation.created", targetType: "invitation", targetId: inv.id, data: { role: input.role } });
    return inv;
  });
  return { invitation, token };
}

export async function revokeInvitation(actor: Actor, invitationId: string) {
  await db.$transaction(async (tx) => {
    const res = await tx.invitation.updateMany({ where: { id: invitationId, workspaceId: actor.workspaceId, acceptedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
    if (res.count === 0) throw new ActionError("That invitation was already used or withdrawn.", "not_found");
    await recordActivity(tx, actor, { verb: "invitation.revoked", targetType: "invitation", targetId: invitationId });
  });
}

export function findInvitation(token: string) {
  if (typeof token !== "string" || token.length < 20 || token.length > 100) return Promise.resolve(null);
  return db.invitation.findUnique({ where: { tokenHash: hashToken(token) }, include: { workspace: true } });
}

/**
 * Accepts a join link. Consuming the link and creating the membership happen in
 * one transaction guarded by "acceptedAt IS NULL", so two people racing for the
 * same link can't both get in.
 */
export async function acceptInvitation(user: { id: string; name: string; email: string }, token: string) {
  const invite = await findInvitation(token);
  if (!invite || invite.revokedAt || invite.acceptedAt || invite.expiresAt < new Date()) {
    throw new ActionError("This invitation link is no longer valid. Ask for a new one.", "not_found");
  }
  if (invite.email && invite.email !== user.email) throw new ActionError(`This invitation is for ${invite.email}.`, "forbidden");
  const existing = await db.membership.findUnique({ where: { userId_workspaceId: { userId: user.id, workspaceId: invite.workspaceId } } });
  if (existing) return { workspace: invite.workspace, alreadyMember: true };
  await db.$transaction(async (tx) => {
    const res = await tx.invitation.updateMany({
      where: { id: invite.id, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
      data: { acceptedAt: new Date(), acceptedById: user.id },
    });
    if (res.count === 0) throw new ActionError("This invitation link has already been used.", "conflict");
    await tx.membership.create({ data: { userId: user.id, workspaceId: invite.workspaceId, role: invite.role } });
    await recordActivity(tx, { userId: user.id, userName: user.name, workspaceId: invite.workspaceId }, { verb: "member.joined", targetType: "member", targetId: user.id, data: { role: invite.role } });
  });
  return { workspace: invite.workspace, alreadyMember: false };
}

async function ownerCount(workspaceId: string) {
  return db.membership.count({ where: { workspaceId, role: "OWNER" } });
}

export async function changeRole(actor: Actor, userId: string, role: Role) {
  return db.$transaction(async (tx) => {
    // Lock the workspace's memberships so two owners demoting each other can't leave none.
    await tx.$queryRaw`SELECT 1 FROM "Membership" WHERE "workspaceId" = ${actor.workspaceId} FOR UPDATE`;
    const m = await tx.membership.findUnique({ where: { userId_workspaceId: { userId, workspaceId: actor.workspaceId } }, include: { user: true } });
    if (!m) throw new ActionError("That person isn't in this workspace.", "not_found");
    if (m.role === "OWNER" && role !== "OWNER" && (await tx.membership.count({ where: { workspaceId: actor.workspaceId, role: "OWNER" } })) <= 1) {
      throw new ActionError("A workspace needs at least one owner. Make someone else an owner first.", "conflict");
    }
    await tx.membership.update({ where: { id: m.id }, data: { role } });
    await recordActivity(tx, actor, { verb: "member.role_changed", targetType: "member", targetId: userId, data: { name: m.user.name, role } });
    return m;
  });
}

export async function removeMember(actor: Actor, userId: string) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "Membership" WHERE "workspaceId" = ${actor.workspaceId} FOR UPDATE`;
    const m = await tx.membership.findUnique({ where: { userId_workspaceId: { userId, workspaceId: actor.workspaceId } }, include: { user: true } });
    if (!m) throw new ActionError("That person isn't in this workspace.", "not_found");
    if (m.role === "OWNER" && (await tx.membership.count({ where: { workspaceId: actor.workspaceId, role: "OWNER" } })) <= 1) {
      throw new ActionError("A workspace needs at least one owner.", "conflict");
    }
    await tx.membership.delete({ where: { id: m.id } });
    const self = userId === actor.userId;
    await recordActivity(tx, actor, { verb: self ? "member.left" : "member.removed", targetType: "member", targetId: userId, data: { name: m.user.name } });
    return m;
  });
}

export { ownerCount };
