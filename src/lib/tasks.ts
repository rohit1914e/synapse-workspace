import { db } from "@/lib/db";
import { recordActivity } from "@/lib/activity";
import { ActionError, type Actor } from "@/lib/errors";
import { GAP, positionBetween } from "@/lib/positions";
import type { TaskStatus } from "@/generated/prisma/enums";
import type { z } from "zod";
import type { taskCreateSchema, taskMoveSchema, taskUpdateSchema } from "@/lib/validation";

export const STATUS_LABEL: Record<TaskStatus, string> = { TODO: "To do", IN_PROGRESS: "In progress", IN_REVIEW: "In review", DONE: "Done" };

export async function createTask(actor: Actor, input: z.output<typeof taskCreateSchema>) {
  return db.$transaction(async (tx) => {
    // Numbers come from the workspace row, incremented atomically: concurrent creates never share one.
    const [{ number }] = await tx.$queryRaw<{ number: number }[]>`
      UPDATE "Workspace" SET "nextTaskNumber" = "nextTaskNumber" + 1 WHERE "id" = ${actor.workspaceId}
      RETURNING "nextTaskNumber" - 1 AS number`;
    const last = await tx.task.findFirst({ where: { workspaceId: actor.workspaceId, status: input.status }, orderBy: { position: "desc" }, select: { position: true } });
    const task = await tx.task.create({
      data: { workspaceId: actor.workspaceId, number, title: input.title, status: input.status, position: (last?.position ?? 0) + GAP, createdById: actor.userId },
    });
    await recordActivity(tx, actor, { verb: "task.created", targetType: "task", targetId: task.id, data: { number, title: task.title } });
    return task;
  });
}

/**
 * Moves a task to a column, directly below `afterId` (or to the top). The
 * destination column is locked for the move, so two people dropping cards
 * into the same column at once are applied one after the other.
 */
export async function moveTask(actor: Actor, input: z.output<typeof taskMoveSchema>) {
  return db.$transaction(async (tx) => {
    const task = await tx.task.findFirst({ where: { id: input.taskId, workspaceId: actor.workspaceId } });
    if (!task) throw new ActionError("That task no longer exists.", "not_found");
    await tx.$queryRaw`SELECT 1 FROM "Task" WHERE "workspaceId" = ${actor.workspaceId} AND "status" = ${input.status}::"TaskStatus" FOR UPDATE`;
    const column = await tx.task.findMany({
      where: { workspaceId: actor.workspaceId, status: input.status, id: { not: task.id } },
      orderBy: [{ position: "asc" }, { id: "asc" }],
      select: { id: true, position: true },
    });
    let index = input.afterId ? column.findIndex((t) => t.id === input.afterId) + 1 : 0;
    if (input.afterId && index === 0) index = column.length; // the neighbour moved away meanwhile: append
    let position = positionBetween(column[index - 1]?.position ?? null, column[index]?.position ?? null);
    if (position === null) {
      // Too close to split: renumber the column with even gaps, then place.
      for (let i = 0; i < column.length; i++) {
        column[i].position = (i + 1) * GAP;
        await tx.task.update({ where: { id: column[i].id }, data: { position: column[i].position } });
      }
      position = positionBetween(column[index - 1]?.position ?? null, column[index]?.position ?? null)!;
    }
    const moved = await tx.task.update({
      where: { id: task.id },
      data: { status: input.status, position, version: { increment: 1 }, updatedAt: new Date() },
    });
    if (task.status !== input.status) {
      await recordActivity(tx, actor, { verb: "task.moved", targetType: "task", targetId: task.id, data: { number: task.number, title: task.title, from: task.status, to: input.status } });
    }
    return moved;
  });
}

/**
 * Saves the task dialog. The edit names the version it started from; if
 * someone else saved in between, nothing is written and the caller is told,
 * instead of silently overwriting their change.
 */
export async function updateTask(actor: Actor, input: z.output<typeof taskUpdateSchema>) {
  return db.$transaction(async (tx) => {
    const task = await tx.task.findFirst({ where: { id: input.taskId, workspaceId: actor.workspaceId }, include: { docLinks: true } });
    if (!task) throw new ActionError("That task no longer exists.", "not_found");
    if (input.assigneeId) {
      const member = await tx.membership.findUnique({ where: { userId_workspaceId: { userId: input.assigneeId, workspaceId: actor.workspaceId } }, include: { user: true } });
      if (!member) throw new ActionError("Assign the task to someone in this workspace.");
    }
    const docs = input.documentIds.length
      ? await tx.document.findMany({ where: { id: { in: input.documentIds }, workspaceId: actor.workspaceId }, select: { id: true } })
      : [];
    if (docs.length !== new Set(input.documentIds).size) throw new ActionError("Link only documents from this workspace.");

    const statusChanged = task.status !== input.status;
    let position = task.position;
    if (statusChanged) {
      const last = await tx.task.findFirst({ where: { workspaceId: actor.workspaceId, status: input.status }, orderBy: { position: "desc" }, select: { position: true } });
      position = (last?.position ?? 0) + GAP;
    }
    const res = await tx.task.updateMany({
      where: { id: task.id, version: input.version },
      data: {
        title: input.title,
        description: input.description,
        assigneeId: input.assigneeId,
        dueDate: input.dueDate ? new Date(`${input.dueDate}T00:00:00Z`) : null,
        status: input.status,
        position,
        version: { increment: 1 },
        updatedAt: new Date(),
      },
    });
    if (res.count === 0) {
      throw new ActionError("Someone else changed this task while you were editing. Reopen it to see their version, then make your change again.", "conflict");
    }
    await tx.taskDocument.deleteMany({ where: { taskId: task.id } });
    if (docs.length) await tx.taskDocument.createMany({ data: docs.map((d) => ({ taskId: task.id, documentId: d.id })) });

    const data = { number: task.number, title: input.title };
    if (input.assigneeId && input.assigneeId !== task.assigneeId) {
      const assignee = await tx.user.findUniqueOrThrow({ where: { id: input.assigneeId }, select: { name: true } });
      await recordActivity(tx, actor, { verb: "task.assigned", targetType: "task", targetId: task.id, data: { ...data, assignee: assignee.name } });
      if (input.assigneeId !== actor.userId) {
        await tx.notification.create({
          data: { userId: input.assigneeId, workspaceId: actor.workspaceId, type: "ASSIGNED", actorId: actor.userId, actorName: actor.userName, taskId: task.id, title: `SYN-${task.number} ${input.title}` },
        });
      }
    }
    if (statusChanged) await recordActivity(tx, actor, { verb: "task.moved", targetType: "task", targetId: task.id, data: { ...data, from: task.status, to: input.status } });
    else await recordActivity(tx, actor, { verb: "task.updated", targetType: "task", targetId: task.id, data });
    return tx.task.findUniqueOrThrow({ where: { id: task.id } });
  });
}

export async function deleteTask(actor: Actor, taskId: string) {
  return db.$transaction(async (tx) => {
    const task = await tx.task.findFirst({ where: { id: taskId, workspaceId: actor.workspaceId } });
    if (!task) throw new ActionError("That task no longer exists.", "not_found");
    await tx.task.delete({ where: { id: task.id } });
    await recordActivity(tx, actor, { verb: "task.deleted", targetType: "task", targetId: task.id, data: { number: task.number, title: task.title } });
  });
}
