import type { Prisma } from "@/generated/prisma/client";
import type { Actor } from "@/lib/errors";

type Tx = Prisma.TransactionClient;

export type ActivityInput = {
  verb: string;
  targetType: "document" | "task" | "comment" | "member" | "invitation" | "workspace" | "version";
  targetId: string;
  data?: Record<string, string | number | boolean | null>;
};

/** Appends one event to the workspace feed. Rows are never updated or deleted (see the migration's trigger). */
export function recordActivity(tx: Tx, actor: Actor, input: ActivityInput) {
  return tx.activity.create({
    data: {
      workspaceId: actor.workspaceId,
      actorId: actor.userId,
      actorName: actor.userName,
      verb: input.verb,
      targetType: input.targetType,
      targetId: input.targetId,
      data: input.data ?? {},
    },
  });
}

const STATUS_LABEL: Record<string, string> = { TODO: "To do", IN_PROGRESS: "In progress", IN_REVIEW: "In review", DONE: "Done" };

type Row = { verb: string; actorName: string; data: unknown };

/** One plain sentence per event, for the feed. */
export function describeActivity(row: Row): string {
  const d = (row.data ?? {}) as Record<string, string | number | null | undefined>;
  const what = d.kind === "BOARD" ? "whiteboard" : "document";
  const task = d.number ? `SYN-${d.number} ${d.title ?? ""}`.trim() : String(d.title ?? "a task");
  switch (row.verb) {
    case "workspace.created":
      return `created the workspace ${d.name ?? ""}`.trim();
    case "workspace.renamed":
      return `renamed the workspace to ${d.name}`;
    case "document.created":
      return `created the ${what} ${d.title}`;
    case "document.edited":
      return `edited the ${what} ${d.title}`;
    case "document.renamed":
      return `renamed a ${what} to ${d.title}`;
    case "document.deleted":
      return `deleted the ${what} ${d.title}`;
    case "version.saved":
      return `saved version "${d.name}" of ${d.title}`;
    case "version.restored":
      return `restored ${d.title} to ${d.name}`;
    case "comment.created":
      return `commented on ${d.title}`;
    case "comment.resolved":
      return `resolved a comment on ${d.title}`;
    case "task.created":
      return `created ${task}`;
    case "task.moved":
      return `moved ${task} to ${STATUS_LABEL[String(d.to)] ?? d.to}`;
    case "task.updated":
      return `updated ${task}`;
    case "task.assigned":
      return `assigned ${task} to ${d.assignee}`;
    case "task.deleted":
      return `deleted ${task}`;
    case "member.joined":
      return `joined as ${String(d.role).toLowerCase()}`;
    case "member.role_changed":
      return `made ${d.name} ${String(d.role).toLowerCase()}`;
    case "member.removed":
      return `removed ${d.name} from the workspace`;
    case "member.left":
      return `left the workspace`;
    case "invitation.created":
      return `created an invitation link for a new ${String(d.role).toLowerCase()}`;
    case "invitation.revoked":
      return `withdrew an invitation link`;
    default:
      return row.verb;
  }
}
