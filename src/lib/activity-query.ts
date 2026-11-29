import { db } from "@/lib/db";

/** A page of the feed, newest first, plus what the list needs to link and colour it. */
export async function activityPage(workspaceId: string, opts: { take: number; before?: bigint }) {
  const rows = await db.activity.findMany({
    where: { workspaceId, ...(opts.before ? { id: { lt: opts.before } } : {}) },
    orderBy: { id: "desc" },
    take: opts.take + 1,
  });
  const more = rows.length > opts.take;
  const page = rows.slice(0, opts.take);
  const docIds = [...new Set(page.filter((r) => r.targetType === "document").map((r) => r.targetId))];
  const actorIds = [...new Set(page.map((r) => r.actorId).filter((x): x is string => !!x))];
  const [docs, users] = await Promise.all([
    docIds.length ? db.document.findMany({ where: { id: { in: docIds }, workspaceId }, select: { id: true } }) : [],
    actorIds.length ? db.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, color: true } }) : [],
  ]);
  return {
    rows: page,
    next: more ? page[page.length - 1].id : null,
    liveDocs: new Set(docs.map((d) => d.id)),
    colors: new Map(users.map((u) => [u.id, u.color])),
  };
}
