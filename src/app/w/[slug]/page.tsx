import type { Metadata } from "next";
import Link from "next/link";
import { FileText, PenTool } from "lucide-react";
import { db } from "@/lib/db";
import { requireWorkspace } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { formatDue, isOverdue, timeAgo } from "@/lib/format";
import { activityPage } from "@/lib/activity-query";
import { STATUS_LABEL } from "@/lib/tasks";
import { ActivityList } from "@/components/app/activity-list";
import { EmptyState, PageHeader } from "@/components/app/page-header";
import { NewPageDialog } from "@/components/app/new-page-dialog";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Home" };

export default async function WorkspaceHome({ params }: PageProps<"/w/[slug]">) {
  const { slug } = await params;
  const { workspace, user, role } = await requireWorkspace(slug);
  const [recent, myTasks, counts, feed] = await Promise.all([
    db.document.findMany({ where: { workspaceId: workspace.id }, orderBy: { updatedAt: "desc" }, take: 6, select: { id: true, title: true, kind: true, updatedAt: true } }),
    db.task.findMany({
      where: { workspaceId: workspace.id, assigneeId: user.id, status: { not: "DONE" } },
      orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { number: "asc" }],
      take: 8,
    }),
    db.task.groupBy({ by: ["status"], where: { workspaceId: workspace.id }, _count: true }),
    activityPage(workspace.id, { take: 12 }),
  ]);
  const count = (s: string) => counts.find((c) => c.status === s)?._count ?? 0;
  const open = count("TODO") + count("IN_PROGRESS") + count("IN_REVIEW");
  const firstName = user.name.split(" ")[0];
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
      <PageHeader
        title={`Hello, ${firstName}`}
        description={
          <>
            {workspace.name} has {open} open {open === 1 ? "task" : "tasks"}
            {myTasks.length > 0 ? `, ${myTasks.length} of them assigned to you.` : "."}
          </>
        }
        actions={can(role, "content.edit") ? <NewPageDialog slug={slug} /> : null}
      />
      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid content-start gap-8">
          <section aria-labelledby="recent-h">
            <div className="flex items-baseline justify-between">
              <h2 id="recent-h" className="text-lg font-semibold">
                Recently changed
              </h2>
              <Link href={`/w/${slug}/pages`} className="text-sm text-muted-foreground hover:text-foreground">
                See all
              </Link>
            </div>
            {recent.length === 0 ? (
              <div className="mt-3">
                <EmptyState title="No documents or whiteboards yet">{can(role, "content.edit") ? "Create one and share the link with your team." : "They'll show up here once an editor creates one."}</EmptyState>
              </div>
            ) : (
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {recent.map((d) => (
                  <li key={d.id}>
                    <Link href={`/w/${slug}/d/${d.id}`} className="flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-3 hover:bg-raised">
                      {d.kind === "DOC" ? <FileText className="size-4 shrink-0 text-sky" aria-label="Document" /> : <PenTool className="size-4 shrink-0 text-amber" aria-label="Whiteboard" />}
                      <span className="min-w-0 flex-1 truncate font-medium">{d.title}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{timeAgo(d.updatedAt)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section aria-labelledby="mine-h">
            <div className="flex items-baseline justify-between">
              <h2 id="mine-h" className="text-lg font-semibold">
                Assigned to you
              </h2>
              <Link href={`/w/${slug}/tasks`} className="text-sm text-muted-foreground hover:text-foreground">
                Task board
              </Link>
            </div>
            {myTasks.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">Nothing assigned to you right now.</p>
            ) : (
              <ul className="mt-3 divide-y divide-border rounded-lg border border-border bg-card">
                {myTasks.map((t) => (
                  <li key={t.id}>
                    <Link href={`/w/${slug}/tasks?task=${t.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 hover:bg-raised">
                      <span className="tabular text-xs text-muted-foreground">SYN-{t.number}</span>
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">{t.title}</span>
                      <span className="text-xs text-muted-foreground">{STATUS_LABEL[t.status]}</span>
                      {t.dueDate && (
                        <span className={cn("text-xs", isOverdue(t.dueDate) ? "text-destructive" : "text-muted-foreground")}>
                          {isOverdue(t.dueDate) ? "Overdue, " : "Due "}
                          {formatDue(t.dueDate)}
                        </span>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
        <section aria-labelledby="feed-h">
          <div className="flex items-baseline justify-between">
            <h2 id="feed-h" className="text-lg font-semibold">
              Latest activity
            </h2>
            <Link href={`/w/${slug}/activity`} className="text-sm text-muted-foreground hover:text-foreground">
              Full feed
            </Link>
          </div>
          <div className="mt-2">
            <ActivityList slug={slug} {...feed} />
          </div>
        </section>
      </div>
    </div>
  );
}
