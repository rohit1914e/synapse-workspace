import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireWorkspace } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { formatBytes, formatDateTime } from "@/lib/format";
import { HistoryView, type VersionRow } from "@/components/editor/history-view";

export const metadata: Metadata = { title: "Version history" };

export default async function HistoryPage({ params }: PageProps<"/w/[slug]/d/[id]/history">) {
  const { slug, id } = await params;
  const { workspace, role } = await requireWorkspace(slug);
  const doc = await db.document.findFirst({ where: { id, workspaceId: workspace.id }, select: { id: true, title: true, kind: true } });
  if (!doc) notFound();
  const versions = await db.documentVersion.findMany({
    where: { documentId: doc.id },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { id: true, kind: true, name: true, createdAt: true, byteLength: true, createdById: true },
  });
  const authorIds = [...new Set(versions.map((v) => v.createdById).filter((x): x is string => !!x))];
  const authors = new Map((await db.user.findMany({ where: { id: { in: authorIds } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const rows: VersionRow[] = versions.map((v) => ({
    id: v.id,
    label: v.name ?? "Autosave",
    kindLabel: v.kind === "MANUAL" ? "Named version" : v.kind === "BACKUP" ? "Saved before a restore" : "Autosave",
    when: formatDateTime(v.createdAt),
    by: v.createdById ? (authors.get(v.createdById) ?? "A former member") : null,
    size: formatBytes(v.byteLength),
  }));
  return <HistoryView slug={slug} document={doc} versions={rows} canRestore={can(role, "content.edit")} />;
}
