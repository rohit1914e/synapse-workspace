import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireWorkspace } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { timeAgo } from "@/lib/format";
import { DocumentClient } from "@/components/editor/document-client";
import type { CommentView } from "@/components/comments/comments-panel";

async function load(slug: string, id: string) {
  const ctx = await requireWorkspace(slug);
  const doc = await db.document.findFirst({ where: { id, workspaceId: ctx.workspace.id }, select: { id: true, title: true, kind: true, createdById: true } });
  if (!doc) notFound();
  return { ...ctx, doc };
}

export async function generateMetadata({ params }: PageProps<"/w/[slug]/d/[id]">): Promise<Metadata> {
  const { slug, id } = await params;
  const { doc } = await load(slug, id);
  return { title: doc.title };
}

export default async function DocumentPage({ params }: PageProps<"/w/[slug]/d/[id]">) {
  const { slug, id } = await params;
  const { user, role, doc, workspace } = await load(slug, id);
  const [comments, members] = await Promise.all([
    db.comment.findMany({
      where: { documentId: doc.id, parentId: null },
      orderBy: { createdAt: "desc" },
      include: { author: { select: { id: true, name: true, color: true } }, replies: { orderBy: { createdAt: "asc" }, include: { author: { select: { id: true, name: true, color: true } } } } },
    }),
    db.membership.findMany({ where: { workspaceId: workspace.id }, select: { user: { select: { id: true, name: true, color: true } } }, orderBy: { createdAt: "asc" } }),
  ]);
  const now = new Date();
  const view: CommentView[] = comments.map((c) => ({
    id: c.id,
    body: c.body,
    quote: c.quote,
    resolved: c.resolvedAt !== null,
    createdAgo: timeAgo(c.createdAt, now),
    author: c.author,
    replies: c.replies.map((r) => ({ id: r.id, body: r.body, createdAgo: timeAgo(r.createdAt, now), author: r.author })),
  }));
  return (
    <DocumentClient
      slug={slug}
      document={{ id: doc.id, title: doc.title, kind: doc.kind }}
      me={user}
      canEdit={can(role, "content.edit")}
      canDelete={role === "OWNER" || (can(role, "content.edit") && doc.createdById === user.id)}
      isOwner={role === "OWNER"}
      comments={view}
      members={members.map((m) => m.user)}
    />
  );
}
