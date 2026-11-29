import type { Metadata } from "next";
import { db } from "@/lib/db";
import { requireWorkspace } from "@/lib/auth";
import { timeAgo } from "@/lib/format";
import { colorFor } from "@/lib/colors";
import { PageHeader, EmptyState } from "@/components/app/page-header";
import { PersonDot } from "@/components/app/people";
import { MarkAllRead, NotificationLink } from "./notifications-client";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage({ params }: PageProps<"/w/[slug]/notifications">) {
  const { slug } = await params;
  const { workspace, user } = await requireWorkspace(slug);
  const items = await db.notification.findMany({ where: { userId: user.id, workspaceId: workspace.id }, orderBy: { createdAt: "desc" }, take: 100 });
  const unread = items.filter((n) => !n.readAt).length;
  const actorIds = [...new Set(items.map((n) => n.actorId).filter((x): x is string => !!x))];
  const colors = new Map((await db.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, color: true } })).map((u) => [u.id, u.color]));
  const now = new Date();
  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-8">
      <PageHeader title="Notifications" description={unread ? `${unread} unread.` : "You're all caught up."} actions={<MarkAllRead slug={slug} disabled={unread === 0} />} />
      <div className="mt-6">
        {items.length === 0 ? (
          <EmptyState title="No notifications yet">You&apos;ll hear here when someone @mentions you in a comment or assigns you a task.</EmptyState>
        ) : (
          <ul className="grid gap-2" data-testid="notifications">
            {items.map((n) => {
              const href = n.type === "MENTION" && n.documentId ? `/w/${slug}/d/${n.documentId}` : n.taskId ? `/w/${slug}/tasks?task=${n.taskId}` : `/w/${slug}`;
              return (
                <li key={n.id}>
                  <NotificationLink slug={slug} id={n.id} unread={!n.readAt} href={href} className={cn("flex gap-3 rounded-lg border p-3 hover:bg-raised", n.readAt ? "border-border" : "border-pink/40 bg-pink/5")}>
                    <PersonDot name={n.actorName} color={(n.actorId && colors.get(n.actorId)) || colorFor(n.actorName)} size="sm" className="mt-0.5" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm">
                        <span className="font-medium">{n.actorName}</span> {n.type === "MENTION" ? "mentioned you on" : "assigned you"} <span className="font-medium">{n.title}</span>
                      </span>
                      {n.excerpt && <span className="mt-1 line-clamp-2 block text-sm text-muted-foreground">{n.excerpt}</span>}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {!n.readAt && <span className="sr-only">Unread, </span>}
                      {timeAgo(n.createdAt, now)}
                    </span>
                  </NotificationLink>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
