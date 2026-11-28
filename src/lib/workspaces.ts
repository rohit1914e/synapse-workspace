import { db, pgErrorCode } from "@/lib/db";
import { recordActivity } from "@/lib/activity";
import { ActionError } from "@/lib/errors";

export async function createWorkspace(user: { id: string; name: string }, input: { name: string; slug: string }) {
  try {
    return await db.$transaction(async (tx) => {
      const ws = await tx.workspace.create({ data: { name: input.name, slug: input.slug } });
      await tx.membership.create({ data: { userId: user.id, workspaceId: ws.id, role: "OWNER" } });
      await recordActivity(tx, { userId: user.id, userName: user.name, workspaceId: ws.id }, { verb: "workspace.created", targetType: "workspace", targetId: ws.id, data: { name: ws.name } });
      return ws;
    });
  } catch (e) {
    if (pgErrorCode(e) === "23505" || (e as { code?: string }).code === "P2002") throw new ActionError("That address is taken. Try another.", "conflict");
    throw e;
  }
}
